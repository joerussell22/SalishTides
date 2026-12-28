// Shared network helpers for SalishTides.
// fetchOnce(url): one in-flight/resolved JSON promise per normalized URL.
// Rejected promises are dropped so a later call can retry.
// Large catalogs (species, waters, rules, stocking, creel, launch details,
// lake recon) load only after Fish, Search, a pin/card, or a Layers control
// that needs those files.
(function () {
  "use strict";
  var cache = {};
  var details = false;

  function normalize(url) {
    try {
      var u = new URL(url, location.href);
      return u.origin + u.pathname + u.search;
    } catch (e) {
      return String(url || "");
    }
  }

  function fetchOnce(url, opts) {
    var key = normalize(url);
    if (cache[key]) return cache[key];
    // Only named public inventories may use the worker's labelled offline copy.
    // Emergency checks and unrecognized URLs keep their no-store default.
    var file = /^\.?\/?data\/([a-z_]+\.(?:geo)?json)$/i.exec(String(url));
    var offlineCopy = file && key === normalize("./data/" + file[1]) &&
      /^(?:boot|predictions|live_obs|waters|places|marine_areas|marine_area_lines|runs|stocking|rivers|counts|water_temp|lake_profiles|creel|species|rigs|hotspots|launch_details)\./.test(file[1]);
    var init = opts || { cache: offlineCopy ? "no-cache" : "no-store" };
    var managed = /^\.?\/?data\/((?:live_obs|predictions|rivers|counts|water_temp|lake_profiles|shellfish|creel|stocking)\.json|shellfish_zones\.geojson)(?:[?#]|$)/.exec(String(url));
    // A cached or older boot cannot veto a retry. Never intercept external URLs.
    var request = managed && key.split("?")[0] === normalize("./data/" + managed[1]) && mapPage
      ? fetchOnce("./data/boot.json").catch(function () { return null; }).then(function (boot) {
          if (boot && !boot.__fromCache && Array.isArray(boot.available_feeds) &&
              boot.available_feeds.indexOf(managed[1]) === -1) {
            throw new Error("Feed not published: " + managed[1]);
          }
          return fetch(url, init);
        }) : fetch(url, init);
    var p = request.then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      var fromCache = r.headers.get("x-st-from-cache") === "1";
      return r.json().then(function (d) {
        if (d && typeof d === "object") d.__fromCache = fromCache;
        return d;
      });
    });
    cache[key] = p;
    p.catch(function () {
      if (cache[key] === p) delete cache[key];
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

  var offBar = null;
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
      offBar.querySelector("button").addEventListener("click", function () {
        if (!isOffline()) {
          syncOfflineBar();
          try { window.dispatchEvent(new Event("salish:online")); } catch (e) {}
        }
      });
      document.body.appendChild(offBar);
    }
    offBar.hidden = false;
  }
  if (typeof window !== "undefined") {
    window.addEventListener("offline", syncOfflineBar);
    window.addEventListener("online", function () {
      syncOfflineBar();
      try { window.dispatchEvent(new Event("salish:online")); } catch (e) {}
    });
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
