// Shared network helpers for SalishTides.
// fetchOnce(url): one in-flight/resolved JSON promise per normalized URL.
// Rejected promises are dropped so a later call can retry.
// Large catalogs (species, waters, rules, stocking, creel, launch details,
// lake recon) load only after Fish, Search, a pin/card, or a Layers control
// that needs those files.
(function () {
  "use strict";
  var cache = {}, pendingOrSaved = {}, forceLive = {}, epochs = {};
  function isCachedResponse(r) {
    var h = r && r.headers;
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" ||
      h.get("X-ST-From-Cache") === "1" ||
      h.get("X-Salish-Cached") === "1" ||
      h.get("x-salish-cached") === "1";
  }
  function readHeader(h, names) {
    if (!h) return null;
    if (typeof h.get === "function") {
      for (var i = 0; i < names.length; i++) {
        var v = h.get(names[i]);
        if (v != null && v !== false) return v;
      }
    }
    if (typeof h.forEach === "function") {
      var target = names[0];
      var found = null;
      h.forEach(function (val, key) {
        if (found == null && String(key).toLowerCase() === target && val != null && val !== false) found = val;
      });
      if (found != null) return found;
    }
    return null;
  }
  function hasHeader(h, names) {
    if (!h) return false;
    if (typeof h.has === "function") {
      for (var i = 0; i < names.length; i++) {
        if (h.has(names[i])) return true;
      }
    }
    return readHeader(h, names) != null;
  }
  var SHELL_META_URL = "./data/shellfish.json";
  var SHELL_ZONES_URL = "./data/shellfish_zones.geojson";
  var SHELL_HOUR = 3600000;
  var SHELL_STALE_H = 24;
  var shellMetaEpoch = 0, shellMetaOfflineEpoch = 0;
  var shellMetaActive = null, shellMetaCurrentEntry = null, shellMetaFresh = null, shellMetaRejected = null;
  var shellPairPendingToken = null, shellPairPendingMeta = null;
  var shellMetaInvalidListeners = [];
  var shellMetaVerifiedListeners = [];
  var inOnlineDispatch = false;

  function hasShellfishCacheHeader(h) {
    if (!h) return false;
    if (hasHeader(h, ["x-st-from-cache", "X-ST-From-Cache", "X-St-From-Cache"]) ||
        hasHeader(h, ["x-salish-cached", "X-Salish-Cached"])) return true;
    var ageNames = ["age", "Age"];
    if (hasHeader(h, ageNames)) {
      var ageVal = readHeader(h, ageNames);
      if (ageVal == null || String(ageVal).trim() === "") return true;
      var ageParts = String(ageVal).split(",");
      for (var ai = 0; ai < ageParts.length; ai++) {
        var agePart = ageParts[ai].trim();
        if (!agePart || !/^\d+$/.test(agePart) || Number(agePart) > 0) return true;
      }
    }
    var cfNames = ["cf-cache-status", "CF-Cache-Status", "Cf-Cache-Status"];
    if (hasHeader(h, cfNames)) {
      var cfVal = readHeader(h, cfNames);
      if (cfVal == null || String(cfVal).trim() === "") return true;
      var cfParts = String(cfVal).split(",");
      for (var ci = 0; ci < cfParts.length; ci++) {
        var cfTok = cfParts[ci].trim().toUpperCase();
        if (cfTok !== "DYNAMIC" && cfTok !== "MISS" && cfTok !== "BYPASS" && cfTok !== "EXPIRED") return true;
      }
    }
    return false;
  }
  function isShellfishCachedResponse(r) {
    return hasShellfishCacheHeader(r && r.headers);
  }
  function makeCachedError() {
    var err = new Error("cached");
    err.__fromCache = true;
    return err;
  }
  function makeAbortError() {
    var err = new Error("aborted");
    err.name = "AbortError";
    return err;
  }
  function isValidShellfishMeta(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return false;
    if (d.__fromCache === true || d.stale === true || !!d.error) return false;
    if (d.status !== "ok") return false;
    if (typeof d.generated_utc !== "string") return false;
    var t = Date.parse(d.generated_utc);
    if (!isFinite(t)) return false;
    var age = (Date.now() - t) / SHELL_HOUR;
    return age >= -1 && age < SHELL_STALE_H;
  }
  function invalidateShellfishFetchCache() {
    var keys = [normalize(SHELL_ZONES_URL), normalize(SHELL_META_URL)];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      epochs[k] = (epochs[k] || 0) + 1;
      delete cache[k];
      delete pendingOrSaved[k];
      forceLive[k] = true;
    }
  }
  function isShellfishMetaRejected(d) {
    return !!(shellMetaRejected && shellMetaRejected.epoch === shellMetaEpoch &&
      d && typeof d === "object" && typeof d.generated_utc === "string" &&
      d.generated_utc === shellMetaRejected.genUtc);
  }
  function invalidateShellfishMeta(reason, badMeta) {
    shellMetaFresh = null;
    shellPairPendingMeta = null;
    var metaKey = normalize(SHELL_META_URL);
    epochs[metaKey] = (epochs[metaKey] || 0) + 1;
    delete cache[metaKey];
    delete pendingOrSaved[metaKey];
    forceLive[metaKey] = true;
    if (reason === "offline") {
      shellMetaOfflineEpoch++;
      shellMetaEpoch++;
      shellMetaRejected = null;
      shellPairPendingToken = null;
      shellMetaCurrentEntry = null;
      invalidateShellfishFetchCache();
      if (shellMetaActive) {
        var cur = shellMetaActive;
        cur.invalidated = true;
        cur.done = true;
        shellMetaActive = null;
        if (cur.controller) {
          try { cur.controller.abort(); } catch (e) { /* ignore */ }
        }
      }
      return;
    }
    if (badMeta && typeof badMeta === "object" && typeof badMeta.generated_utc === "string") {
      shellMetaRejected = { epoch: shellMetaEpoch, genUtc: badMeta.generated_utc };
    }
    var list = shellMetaInvalidListeners.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](reason || "invalid", badMeta || null); } catch (e) { /* ignore */ }
    }
  }
  function onShellfishMetaInvalidated(fn) {
    if (typeof fn !== "function") return;
    if (shellMetaInvalidListeners.indexOf(fn) < 0) shellMetaInvalidListeners.push(fn);
  }
  function onShellfishPairVerified(fn) {
    if (typeof fn !== "function") return;
    if (shellMetaVerifiedListeners.indexOf(fn) < 0) shellMetaVerifiedListeners.push(fn);
  }
  function notifyShellPairVerified(meta) {
    var list = shellMetaVerifiedListeners.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i](meta); } catch (e) { /* ignore */ }
    }
  }
  function beginShellfishPairCheck(token) {
    shellPairPendingToken = token;
    shellPairPendingMeta = null;
    var list = shellMetaInvalidListeners.slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i]("pair_pending", null); } catch (e) { /* ignore */ }
    }
  }
  function finishShellfishPairCheck(token, ok, meta) {
    if (shellPairPendingToken === token) shellPairPendingToken = null;
    shellPairPendingMeta = null;
    if (ok && !isOffline() && isValidShellfishMeta(meta) && !isShellfishMetaRejected(meta)) {
      shellMetaFresh = { data: meta, epoch: shellMetaEpoch, offlineEpoch: shellMetaOfflineEpoch };
      delete forceLive[normalize(SHELL_META_URL)];
      notifyShellPairVerified(meta);
      return;
    }
    if (!ok) {
      invalidateShellfishMeta("pair_failed", meta || null);
    }
  }
  function cancelShellfishPairCheck(token) {
    if (shellPairPendingToken !== token) return;
    shellPairPendingToken = null;
    var pending = shellPairPendingMeta;
    shellPairPendingMeta = null;
    if (pending && !isOffline() &&
        pending.epoch === shellMetaEpoch &&
        pending.offlineEpoch === shellMetaOfflineEpoch &&
        isValidShellfishMeta(pending.data) &&
        !isShellfishMetaRejected(pending.data)) {
      shellMetaFresh = { data: pending.data, epoch: pending.epoch, offlineEpoch: pending.offlineEpoch };
      delete forceLive[normalize(SHELL_META_URL)];
      notifyShellPairVerified(pending.data);
    }
  }
  function isShellfishPairPending() {
    return shellPairPendingToken != null;
  }
  function isCompatibleRefreshEvent(active, evType) {
    if (!active || !active.forced) return false;
    if (evType && active.trigger === evType) return true;
    if (active.pairEvent && evType === active.pairEvent) return true;
    if (evType === "salish:online" && inOnlineDispatch && active.pairEvent === "online") return true;
    return false;
  }
  function subscribeShellMeta(entry, signal) {
    if (signal && signal.aborted) return Promise.reject(makeAbortError());
    return new Promise(function (resolve, reject) {
      var settled = false;
      var sub = { aborted: false, signal: signal || null, onAbort: null };
      entry.consumers.push(sub);
      function detach() {
        var idx = entry.consumers.indexOf(sub);
        if (idx >= 0) entry.consumers.splice(idx, 1);
        if (sub.signal && sub.onAbort && typeof sub.signal.removeEventListener === "function") {
          sub.signal.removeEventListener("abort", sub.onAbort);
        }
        sub.onAbort = null;
      }
      function cancel() {
        if (settled) return;
        settled = true;
        sub.aborted = true;
        detach();
        if (entry.consumers.length === 0) {
          entry.invalidated = true;
          entry.done = true;
          if (shellMetaActive === entry) shellMetaActive = null;
          if (shellMetaCurrentEntry === entry) shellMetaCurrentEntry = null;
          if (entry.controller) {
            try { entry.controller.abort(); } catch (e) { /* ignore */ }
          }
        }
        reject(makeAbortError());
      }
      if (signal && typeof signal.addEventListener === "function") {
        sub.onAbort = cancel;
        signal.addEventListener("abort", cancel);
      }
      entry.promise.then(function (data) {
        if (settled || sub.aborted || (signal && signal.aborted)) return;
        settled = true;
        detach();
        if (isOffline() || entry.invalidated ||
            entry.offlineEpoch !== shellMetaOfflineEpoch ||
            entry.epoch !== shellMetaEpoch) {
          reject(new Error("shellfish metadata invalidated"));
          return;
        }
        resolve(data);
      }, function (err) {
        if (settled || sub.aborted || (signal && signal.aborted)) return;
        settled = true;
        detach();
        reject(err);
      });
    });
  }
  function shellfishMeta(opts) {
    opts = opts || {};
    var force = !!opts.force;
    var signal = opts.signal || null;
    var consumer = opts.consumer ? String(opts.consumer) : "";
    var eventType = opts.eventType ? String(opts.eventType) : (force ? "reload" : "initial");
    if (signal && signal.aborted) return Promise.reject(makeAbortError());
    if (isOffline()) {
      shellMetaFresh = null;
      return Promise.reject(new Error("offline"));
    }
    if (shellMetaActive && !shellMetaActive.done && !shellMetaActive.invalidated &&
        shellMetaActive.offlineEpoch === shellMetaOfflineEpoch &&
        shellMetaActive.epoch === shellMetaEpoch) {
      if (!force) {
        if (consumer) shellMetaActive.seenBy[consumer] = true;
        return subscribeShellMeta(shellMetaActive, signal);
      }
      var compatible = isCompatibleRefreshEvent(shellMetaActive, eventType);
      var otherConsumer = !!(consumer && !shellMetaActive.seenBy[consumer]);
      if (compatible && otherConsumer) {
        shellMetaActive.seenBy[consumer] = true;
        return subscribeShellMeta(shellMetaActive, signal);
      }
    }
    if (!force && shellPairPendingToken == null && shellMetaFresh && shellMetaFresh.epoch === shellMetaEpoch &&
        shellMetaFresh.offlineEpoch === shellMetaOfflineEpoch) {
      if (isValidShellfishMeta(shellMetaFresh.data) && !isShellfishMetaRejected(shellMetaFresh.data)) {
        return Promise.resolve(shellMetaFresh.data);
      }
      shellMetaFresh = null;
    }
    if (force) {
      shellMetaEpoch++;
      shellMetaFresh = null;
      shellMetaRejected = null;
      shellPairPendingMeta = null;
    }
    var AC = typeof AbortController === "function" ? AbortController
      : (typeof window !== "undefined" && typeof window.AbortController === "function" ? window.AbortController : null);
    var sharedCtl = AC ? new AC() : null;
    var sharedSignal = sharedCtl ? sharedCtl.signal : null;
    var pairEvent = eventType === "online" ? "salish:online" : (eventType === "salish:online" ? "online" : null);
    var entry = {
      epoch: shellMetaEpoch,
      offlineEpoch: shellMetaOfflineEpoch,
      forced: force,
      trigger: eventType,
      pairEvent: pairEvent,
      seenBy: Object.create(null),
      consumers: [],
      controller: sharedCtl,
      done: false,
      invalidated: false,
      promise: null
    };
    if (consumer) entry.seenBy[consumer] = true;
    shellMetaActive = entry;
    shellMetaCurrentEntry = entry;
    var init = sharedSignal ? { cache: "no-store", signal: sharedSignal } : { cache: "no-store" };
    var metaKey = normalize(SHELL_META_URL);
    var netReq = (!force && mapPage)
      ? checkBootFor("shellfish.json", false).then(function () {
          if (sharedSignal && sharedSignal.aborted) throw makeAbortError();
          return fetch(SHELL_META_URL, init);
        })
      : fetch(SHELL_META_URL, init);
    entry.promise = netReq.then(function (r) {
      if (!r || !r.ok || r.redirected) throw new Error("HTTP " + (r ? r.status : 0));
      if (hasShellfishCacheHeader(r.headers)) throw makeCachedError();
      return Promise.resolve(r.json()).then(function (d) {
        if (!d || typeof d !== "object" || Array.isArray(d)) throw new Error("invalid shellfish metadata");
        if (d.__fromCache === true) throw makeCachedError();
        return d;
      });
    }).then(function (d) {
      entry.done = true;
      if (shellMetaActive === entry) shellMetaActive = null;
      var stillOwned = !isOffline() && !entry.invalidated &&
        !(sharedSignal && sharedSignal.aborted) &&
        shellMetaCurrentEntry === entry &&
        entry.offlineEpoch === shellMetaOfflineEpoch &&
        entry.epoch === shellMetaEpoch;
      if (stillOwned) {
        if (isValidShellfishMeta(d) && !isShellfishMetaRejected(d)) {
          if (shellPairPendingToken != null) {
            shellPairPendingMeta = { data: d, epoch: entry.epoch, offlineEpoch: entry.offlineEpoch };
          } else {
            shellMetaFresh = { data: d, epoch: entry.epoch, offlineEpoch: entry.offlineEpoch };
            delete forceLive[metaKey];
          }
        } else {
          shellMetaFresh = null;
          shellPairPendingMeta = null;
          forceLive[metaKey] = true;
        }
      }
      return d;
    }, function (err) {
      entry.done = true;
      if (shellMetaActive === entry) shellMetaActive = null;
      if (!entry.invalidated && shellMetaCurrentEntry === entry &&
          entry.epoch === shellMetaEpoch && entry.offlineEpoch === shellMetaOfflineEpoch) {
        shellMetaFresh = null;
        shellPairPendingMeta = null;
        forceLive[metaKey] = true;
      }
      throw err;
    });
    entry.promise.catch(function () {});
    return subscribeShellMeta(entry, signal);
  }
  // Do this before consumers handle recovery. A late offline response may
  // finish after reconnect, but must never displace the new live promise.
  window.addEventListener("salish:online", function () {
    Object.keys(pendingOrSaved).forEach(function (key) {
      epochs[key] = (epochs[key] || 0) + 1;
      delete cache[key];
      forceLive[key] = true;
    });
    pendingOrSaved = {};
    invalidateShellfishFetchCache();
    shellMetaFresh = null;
  });
  var details = false;

  function normalize(url) {
    try {
      var u = new URL(url, location.href);
      return u.origin + u.pathname + u.search;
    } catch (e) {
      return String(url || "");
    }
  }

  function checkBootFor(feedName, isRetry) {
    var bootKey = normalize("./data/boot.json");
    var bootOpts = isRetry && forceLive[bootKey] ? { cache: "no-store" } : undefined;
    return fetchOnce("./data/boot.json", bootOpts).catch(function () { return null; }).then(function (boot) {
      var vetoed = !!(boot && !boot.__fromCache && Array.isArray(boot.available_feeds) &&
        boot.available_feeds.indexOf(feedName) === -1);
      if (vetoed && isRetry && !bootOpts) {
        return fetchOnce("./data/boot.json", { cache: "no-store" }).catch(function () { return null; }).then(function (freshBoot) {
          if (freshBoot && !freshBoot.__fromCache && Array.isArray(freshBoot.available_feeds) &&
              freshBoot.available_feeds.indexOf(feedName) === -1) {
            throw new Error("Feed not published: " + feedName);
          }
        });
      }
      if (vetoed) throw new Error("Feed not published: " + feedName);
    });
  }

  function fetchOnce(url, opts) {
    var key = normalize(url);
    var bypass = !!(opts && (opts.cache === "no-store" || opts.retry === true || opts.forceLive === true));
    if (!bypass && cache[key]) return cache[key];
    // Only named public inventories may use the worker's labelled offline copy.
    // Emergency checks, unrecognized URLs, and post-failure/online retries use no-store.
    var file = /^\.?\/?data\/([a-z_]+\.(?:geo)?json)$/i.exec(String(url));
    var offlineCopy = file && key === normalize("./data/" + file[1]) &&
      /^(?:boot|predictions|live_obs|waters|places|marine_areas|marine_area_lines|runs|stocking|rivers|counts|water_temp|lake_profiles|creel|species|rigs|hotspots|launch_details)\./.test(file[1]);
    var wantNoStore = bypass || !!forceLive[key];
    var init = {};
    if (opts && typeof opts === "object") {
      Object.keys(opts).forEach(function (k) {
        if (k !== "retry" && k !== "forceLive") init[k] = opts[k];
      });
    }
    if (wantNoStore) init.cache = "no-store";
    else if (!init.cache) init.cache = offlineCopy ? "no-cache" : "no-store";
    var reqEpoch = (epochs[key] = (epochs[key] || 0) + 1);
    var managed = /^\.?\/?data\/((?:live_obs|predictions|rivers|counts|water_temp|lake_profiles|shellfish|creel|stocking)\.json|shellfish_zones\.geojson)(?:[?#]|$)/.exec(String(url));
    var keyPath = key.split("?")[0];
    var isShellfish = keyPath === normalize("./data/shellfish_zones.geojson") ||
      keyPath === normalize("./data/shellfish.json");
    // A cached or older boot cannot veto a retry. Never intercept external URLs.
    var request = managed && keyPath === normalize("./data/" + managed[1]) && mapPage
      ? checkBootFor(managed[1], bypass).then(function () { return fetch(url, init); })
      : fetch(url, init);
    var p = request.then(function (r) {
      if (!r.ok || (isShellfish && r.redirected)) throw new Error("HTTP " + r.status);
      var fromCache = isCachedResponse(r) || (isShellfish && isShellfishCachedResponse(r));
      return r.json().then(function (d) {
        var effectiveFromCache = fromCache || !!(d && typeof d === "object" && d.__fromCache === true);
        if (d && typeof d === "object") d.__fromCache = effectiveFromCache;
        if (epochs[key] !== reqEpoch || cache[key] !== p) return d;
        var unavail = !!(d && typeof d === "object" && !Array.isArray(d) &&
          (d.status === "unavailable" || d.status === "error" || d.stale === true || !!d.error));
        if (unavail) {
          delete cache[key];
          delete pendingOrSaved[key];
          forceLive[key] = true;
        } else if (effectiveFromCache) {
          if (isShellfish) {
            delete cache[key];
            delete pendingOrSaved[key];
          } else {
            pendingOrSaved[key] = true;
          }
          forceLive[key] = true;
        } else {
          delete pendingOrSaved[key];
          delete forceLive[key];
        }
        return d;
      });
    });
    cache[key] = p;
    pendingOrSaved[key] = true;
    p.catch(function () {
      if (epochs[key] !== reqEpoch || cache[key] !== p) return;
      delete cache[key];
      delete pendingOrSaved[key];
      forceLive[key] = true;
    });
    return p;
  }

  function needDetails() {
    if (details) return;
    details = true;
    try { window.dispatchEvent(new Event("salish:details")); } catch (e) { /* old browser */ }
  }

  function whenDetails(fn) {
    if (details) {
      try { fn(); } catch (e) { if (window.console) console.warn(e); }
      return;
    }
    window.addEventListener("salish:details", function () {
      try { fn(); } catch (e) { if (window.console) console.warn(e); }
    });
  }

  function afterFirstPaint(fn) {
    var ran = false;
    var go = function () {
      if (ran) return;
      ran = true;
      var run = function () {
        try { fn(); } catch (e) { if (window.console) console.warn(e); }
      };
      // Wait until the map is interactive so first-paint stays small.
      if (window.SalishReady) {
        if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 800 });
        else setTimeout(run, 0);
      } else {
        window.addEventListener("salish:ready", function () {
          if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 800 });
          else setTimeout(run, 0);
        });
      }
    };
    if (window.SalishFirstPaint) go();
    else window.addEventListener("salish:firstpaint", go);
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#fishBtn") || t.closest("#runsBtn") || t.closest("#layersBtn") || t.closest("#hotToggle") || t.closest("#sheetGrip") || t.closest(".brand") || t.closest("#wxStrip")) needDetails();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" || ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K"))) needDetails();
  });
  window.addEventListener("salish:card", needDetails);

  // Sticky rows under a sticky panel header (Fish guide tabs, Rigs & knots Kind row): the header's height changes with
  // width, wrapping, fonts and the iPhone safe area, so a hard-coded offset hides the row under it (390 px: 110 px header
  // over an 82 px offset) or leaves a gap. Write the header's real height to a CSS custom property on the scroll host and
  // keep it current; CSS reads it as `top:var(<prop>, <old fallback>)`.
  function pinBelow(header, host, prop) {
    if (!header || !host || !prop) return;
    var set = function () {
      var h = header.getBoundingClientRect().height;
      if (h > 0) host.style.setProperty(prop, Math.round(h * 100) / 100 + "px");
    };
    set();
    if (window.ResizeObserver) new ResizeObserver(set).observe(header);
    else window.addEventListener("resize", set);
  }

  var mapPage = !!(document.getElementById && document.getElementById("map"));
  if (mapPage) fetchOnce("./data/boot.json").catch(function () {});
  window.fetchOnce = fetchOnce;
  window.SalishFetch = {
    pinBelow: pinBelow,
    once: fetchOnce,
    retry: function (url, opts) {
      return fetchOnce(url, Object.assign({}, opts, { cache: "no-store", retry: true }));
    },
    normalize: normalize,
    needDetails: needDetails,
    whenDetails: whenDetails,
    afterFirstPaint: afterFirstPaint,
    detailsReady: function () { return details; },
    hasShellfishCacheHeader: hasShellfishCacheHeader,
    shellfishMeta: shellfishMeta,
    invalidateShellfishMeta: invalidateShellfishMeta,
    onShellfishMetaInvalidated: onShellfishMetaInvalidated,
    onShellfishPairVerified: onShellfishPairVerified,
    beginShellfishPairCheck: beginShellfishPairCheck,
    finishShellfishPairCheck: finishShellfishPairCheck,
    cancelShellfishPairCheck: cancelShellfishPairCheck,
    isShellfishPairPending: isShellfishPairPending,
    isShellfishMetaRejected: isShellfishMetaRejected,
    _inOnlineDispatch: function () { return inOnlineDispatch; }
  };

  // Shared calm Blackboard Blueprint state helper (empty / error / offline / loading)
  // plus a single unobtrusive offline bar that fires salish:online on recovery.
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeExt(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }
  function isOffline() { return typeof navigator !== "undefined" && navigator.onLine === false; }
  function stateBox(opts) {
    opts = opts || {};
    var kind = opts.kind === "loading" || opts.kind === "empty" || opts.kind === "offline" ? opts.kind : "error";
    var role = kind === "error" || kind === "offline" ? "alert" : "status";
    var h = '<div class="st-state st-state-' + kind + '" role="' + role + '">';
    if (opts.title) h += '<p class="st-state-title">' + escHtml(opts.title) + "</p>";
    if (opts.detail) h += '<p class="st-state-detail">' + escHtml(opts.detail) + "</p>";
    var acts = "";
    if (opts.retryLabel) {
      acts += '<button type="button" class="st-state-retry" data-st-retry="1">' + escHtml(opts.retryLabel) + "</button>";
    }
    var href = opts.link && safeExt(opts.link.href);
    if (href) {
      var lbl = String(opts.link.label || "Source");
      if (!/↗$/.test(lbl)) lbl += " ↗";
      acts += '<a class="st-state-link" href="' + escHtml(href) + '" target="_blank" rel="noopener noreferrer">' + escHtml(lbl) + "</a>";
    }
    if (acts) h += '<div class="st-state-acts">' + acts + "</div>";
    return h + "</div>";
  }

  var offBar = null, retryId = 0;
  function resetRetryBtn() {
    var btn = offBar && offBar.querySelector && offBar.querySelector("button");
    if (!btn) return;
    btn.disabled = false;
    btn.textContent = "Retry";
  }
  function recovered(fromOnline) {
    ++retryId;
    if (offBar) offBar.hidden = true;
    resetRetryBtn();
    var prev = inOnlineDispatch;
    inOnlineDispatch = !!fromOnline;
    try { window.dispatchEvent(new Event("salish:online")); } catch (e) {}
    finally { inOnlineDispatch = prev; }
  }
  function retryConnection() {
    // navigator.onLine is a hint. Verify a same-origin network response,
    // never a service worker snapshot or a captive portal's HTML.
    var btn = offBar.querySelector("button"), id = ++retryId;
    var ctl = new AbortController();
    var limit = setTimeout(function () { ctl.abort(); }, 10000);
    btn.disabled = true;
    btn.textContent = "Checking…";
    fetch("./data/boot.json", { cache: "no-store", signal: ctl.signal }).then(function (r) {
      if (!r.ok || r.redirected || isCachedResponse(r)) throw new Error("Offline");
      return r.json();
    }).then(function (boot) {
      if (!boot || typeof boot !== "object" || Array.isArray(boot) || boot.__fromCache === true) throw new Error("Invalid boot");
      if (id === retryId) recovered(false);
    }).catch(function () {
      if (id === retryId) offBar.querySelector("span").textContent = "Still offline — live feeds unavailable.";
    }).finally(function () {
      clearTimeout(limit);
      if (id === retryId) resetRetryBtn();
    });
  }
  function syncOfflineBar() {
    if (typeof document === "undefined" || !document.body) return;
    var off = isOffline();
    if (!off) {
      if (offBar) offBar.hidden = true;
      return;
    }
    if (!offBar) {
      offBar = document.createElement("div");
      offBar.id = "stOfflineBar";
      offBar.className = "st-offline-bar";
      offBar.setAttribute("role", "status");
      offBar.setAttribute("aria-live", "polite");
      offBar.innerHTML = '<span>Offline — live weather, alerts, and feeds paused.</span>' +
        '<button type="button" class="st-state-retry" data-st-retry="1">Retry</button>';
      offBar.querySelector("button").addEventListener("click", retryConnection);
      document.body.appendChild(offBar);
    }
    offBar.hidden = false;
  }
  if (typeof window !== "undefined") {
    window.addEventListener("offline", function () {
      invalidateShellfishMeta("offline");
      ++retryId;
      resetRetryBtn();
      syncOfflineBar();
    });
    window.addEventListener("online", function () { recovered(true); });
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", syncOfflineBar);
      else syncOfflineBar();
    }
  }
  window.SalishState = {
    isOffline: isOffline,
    box: stateBox,
    syncOffline: syncOfflineBar
  };
})();
