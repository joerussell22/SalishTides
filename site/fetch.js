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
  function isShellfishCachedResponse(r) {
    var h = r && r.headers;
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
  // Do this before consumers handle recovery. A late offline response may
  // finish after reconnect, but must never displace the new live promise.
  window.addEventListener("salish:online", function () {
    Object.keys(pendingOrSaved).forEach(function (key) {
      epochs[key] = (epochs[key] || 0) + 1;
      delete cache[key];
      forceLive[key] = true;
    });
    pendingOrSaved = {};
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
      if (!r.ok) throw new Error("HTTP " + r.status);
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
          pendingOrSaved[key] = true;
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
    detailsReady: function () { return details; }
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
  function recovered() {
    ++retryId;
    if (offBar) offBar.hidden = true;
    resetRetryBtn();
    try { window.dispatchEvent(new Event("salish:online")); } catch (e) {}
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
      if (id === retryId) recovered();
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
    window.addEventListener("offline", function () { ++retryId; resetRetryBtn(); syncOfflineBar(); });
    window.addEventListener("online", recovered);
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
