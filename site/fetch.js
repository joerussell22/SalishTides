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
    var init = opts || { cache: "no-store" };
    var p = fetch(url, init).then(function (r) {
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

  window.fetchOnce = fetchOnce;
  window.SalishFetch = {
    once: fetchOnce,
    normalize: normalize,
    needDetails: needDetails,
    whenDetails: whenDetails,
    afterFirstPaint: afterFirstPaint,
    detailsReady: function () { return details; }
  };
})();
