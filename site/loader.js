// Load secondary add-on scripts in order right after the base map paints its first frame
// so MapLibre boot never competes with 20 add-ons on slow mobile links.
requestAnimationFrame(function () {
  var list = [
    "./verdict.js", "./vendor/pmtiles.js", "./tap.js", "./recon.js", "./species.js", "./rigs.js", "./places.js", "./runs.js",
    "./weather.js", "./stocking.js", "./waters.js", "./reports.js", "./today.js",
    "./search-match.js", "./stop-context.js", "./discover.js", "./border.js", "./hotspots.js", "./conditions.js",
    "./overlays.js", "./affiliate.js", "./support.js", "./gps.js", "./config.js", "./analytics.js"
  ];
  list.forEach(function (src) {
    var s = document.createElement("script");
    s.src = src;
    s.async = false; // preserve exact execution order
    if (src === "./vendor/pmtiles.js") {
      s.onload = function () { try { window.dispatchEvent(new Event("salish:pmtiles")); } catch (e) {} };
    }
    if (src === "./discover.js") {
      // The native popover holds a single tap while scripts are still loading.
      // Escape and outside taps dismiss it, so a canceled search stays closed.
      s.onload = s.onerror = function () {
        var btn = document.getElementById("searchBtn"), wait = document.getElementById("searchWait");
        if (!btn || !wait) return;
        if (!window.SalishSearch || !window.SalishSearch.open) {
          wait.textContent = "Search unavailable. Reload to retry.";
          return;
        }
        var pending = !!wait.hidePopover && wait.matches(":popover-open");
        if (pending) wait.hidePopover();
        btn.removeAttribute("popovertarget");
        btn.removeAttribute("popovertargetaction");
        if (pending) window.SalishSearch.open();
      };
    }
    document.body.appendChild(s);
  });
});
