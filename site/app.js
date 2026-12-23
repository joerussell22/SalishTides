// SalishTides Wave 0 shell: reads ./data/live_obs.json (relative path) and
// shows each station with its observation time in Pacific Time.
(function () {
  "use strict";
  var list = document.getElementById("obs");
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

  function pt(iso) {
    var d = new Date(iso);
    return d.toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";
  }
  function dir(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16] + " "; }
  function item(html) { var li = document.createElement("li"); li.innerHTML = html; return li; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  fetch("./data/live_obs.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (data) {
      list.innerHTML = "";
      var ids = Object.keys(data.stations || {});
      if (!ids.length) { list.appendChild(item('<span class="muted">No stations configured yet.</span>')); return; }
      ids.forEach(function (id) {
        var s = data.stations[id];
        if (s.status !== "ok") {
          list.appendChild(item("<b>" + esc(s.name) + '</b><span class="muted">Reading unavailable right now.</span>'));
          return;
        }
        var wind = s.wind_kt == null ? "wind not reported" : "from " + dir(s.wind_dir_deg) + s.wind_kt + " kt" + (s.gust_kt != null ? ", gusts " + s.gust_kt : "");
        list.appendChild(item("<b>" + esc(s.name) + '</b><span class="num">Wind ' + esc(wind) + '</span><span class="muted">Observed ' + esc(pt(s.observed_utc)) + '</span>'));
      });
    })
    .catch(function () {
      list.innerHTML = "";
      list.appendChild(item('<span class="muted">Live readings are unavailable right now. The rest of the app still works.</span>'));
    });

  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
