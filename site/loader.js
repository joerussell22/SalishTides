// Preserve provider order. Search and warnings must work even if a tile server never responds.
requestAnimationFrame(function () {
  var list = [
    "./verdict.js", "./tap.js", "./recon.js", "./species.js", "./rigs.js", "./gps.js", "./places.js",
    "./weather.js", "./stocking.js", "./waters.js", "./reports.js", "./search-match.js", "./discover.js"
  ];
  var later = [
    "./vendor/pmtiles.js", "./runs.js", "./today.js", "./border.js", "./hotspots.js", "./conditions.js",
    "./overlays.js", "./affiliate.js", "./support.js", "./config.js", "./analytics.js"
  ];
  function add(src) {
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
          wait.setAttribute("role", "status");
          wait.removeAttribute("aria-label");
          wait.textContent = "Search unavailable. Reload to retry.";
          return;
        }
        var pending = !!wait.hidePopover && wait.matches(":popover-open");
        var field = wait.querySelector("input");
        var query = pending && field ? field.value : "";
        if (pending) wait.hidePopover();
        wait.textContent = "";
        wait.setAttribute("role", "status");
        wait.removeAttribute("aria-label");
        btn.removeAttribute("popovertarget");
        btn.removeAttribute("popovertargetaction");
        if (pending) window.SalishSearch.open(query);
      };
    }
    document.body.appendChild(s);
  }
  list.forEach(add);
  var started = false, map = window.SalishMap;
  function startLater() {
    if (started) return;
    started = true;
    clearTimeout(deadline);
    if (map && map.off) map.off("idle", schedule);
    later.forEach(add);
  }
  function schedule() {
    if (window.requestIdleCallback) window.requestIdleCallback(startLater, { timeout: 400 });
    else setTimeout(startLater, 0);
  }
  // MapLibre may have already reached idle, or may never reach it when tiles fail.
  var deadline = setTimeout(startLater, 1000);
  if (!map || !map.once || (map.loaded && map.loaded())) schedule();
  else map.once("idle", schedule);
});
