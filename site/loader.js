// Load secondary add-on scripts in order right after the base map paints its first frame
// so MapLibre boot never competes with 20 add-ons on slow mobile links.
requestAnimationFrame(function () {
  var list = [
    "./verdict.js", "./vendor/pmtiles.js", "./tap.js", "./recon.js", "./species.js", "./rigs.js", "./places.js", "./runs.js",
    "./weather.js", "./stocking.js", "./water-profiles.js", "./waters.js", "./reports.js", "./today.js",
    "./search-match.js", "./discover.js", "./border.js", "./hotspots.js", "./conditions.js",
    "./overlays.js", "./affiliate.js", "./support.js", "./gps.js", "./config.js", "./analytics.js"
  ];
  list.forEach(function (src) {
    var s = document.createElement("script");
    s.src = src;
    s.async = false; // preserve exact execution order
    if (src === "./vendor/pmtiles.js") {
      s.onload = function () { try { window.dispatchEvent(new Event("salish:pmtiles")); } catch (e) {} };
    }
    document.body.appendChild(s);
  });
});
