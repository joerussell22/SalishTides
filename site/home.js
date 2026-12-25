// Home front door (master design 4.2, 4.3): the live Puget Sound pulse bar under the nav.
// Its facts come from the small `pulse` block of boot.json: a few hours of NOAA's tide and current curves, which this
// file reads at the page's own clock, so a tab left open keeps up with the water and fails closed once the curves run
// out (never a direction arrow from data over 2 h old).
(function () {
  "use strict";
  var HOUR = 3600000, STALE = 2 * HOUR, STEADY_FT_HR = 0.1, SLACK_KT = 0.15, NEAR_SLACK = 20 * 60000;
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  var CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  function clock(t) { return CLOCK.format(t); }
  function compass(deg) { return COMPASS[Math.round(deg / 22.5) % 16]; }
  function valueAt(series, t) {
    for (var i = 1; i < series.length; i++) {
      var a = Date.parse(series[i - 1][0]), b = Date.parse(series[i][0]);
      if (t >= a && t <= b) return series[i - 1][1] + (series[i][1] - series[i - 1][1]) * (t - a) / (b - a);
    }
    return null;
  }
  // Vertical tide state: arrow + word + height above MLLW. The word is the slope through now, read half an hour either side.
  function tide(pulse, now) {
    var t = pulse && pulse.tide;
    if (!t || t.status !== "ok") return null;
    var h = valueAt(t.series, now), a = valueAt(t.series, now - HOUR / 2), b = valueAt(t.series, now + HOUR / 2);
    if (h == null || a == null || b == null) return null;
    var trend = b - a > STEADY_FT_HR ? "rising" : a - b > STEADY_FT_HR ? "falling" : "steady";
    return { arrow: { rising: "↑", falling: "↓", steady: "→" }[trend], word: trend[0].toUpperCase() + trend.slice(1),
             station: t.name, height: (h < 0 ? "−" : "+") + Math.abs(h).toFixed(1) };
  }
  function flow(cur, phase, kt) {
    var deg = phase === "flood" ? cur.flood_dir_deg : cur.ebb_dir_deg;
    if (deg == null || !isFinite(deg)) return null; // no bearing from NOAA: no arrow either
    return { arrow: ARROWS[Math.round(deg / 45) % 8], word: phase === "flood" ? "Flooding" : "Ebbing", dir: compass(deg), deg: Math.round(deg), kt: Math.abs(kt).toFixed(1) };
  }
  // Horizontal current state: compass arrow + flow word + direction + bearing + knots, and the next slack alongside.
  // At slack (under 0.15 kt, or the turn under 20 minutes away: the live map's own test, app.js currentState) it names the turn.
  function current(pulse, now) {
    var cur = pulse && pulse.current;
    if (!cur || cur.status !== "ok") return null;
    var v = valueAt(cur.series, now);
    if (v == null) return null;
    var at = function (s) { return Date.parse(s.time_utc); };
    var slacks = (cur.slacks || []).filter(function (s) { return isFinite(at(s)); });
    var next = slacks.filter(function (s) { return at(s) > now; })[0] || null;
    var last = slacks.filter(function (s) { return at(s) <= now; }).pop() || null;
    var turning = !!next && at(next) - now < NEAR_SLACK;
    if (Math.abs(v) < SLACK_KT || turning) {
      var turn = turning ? next : last;
      var then = turn && (turn.label === "before flood" ? flow(cur, "flood", v) : turn.label === "before ebb" ? flow(cur, "ebb", v) : null);
      return { arrow: "→", word: "Slack", at: turn ? clock(at(turn)) : "", then: then ? { word: then.word, dir: then.dir, deg: then.deg } : null };
    }
    var f = flow(cur, v < 0 ? "ebb" : "flood", v);
    if (f) f.slack = next ? clock(at(next)) : "";
    return f;
  }
  function wind(pulse, now) {
    var w = pulse && pulse.wind, seen = w && Date.parse(w.observed_utc);
    if (!w || w.status !== "ok" || !isFinite(seen) || now - seen > STALE) return null;
    return { text: compass(w.dir_deg) + " " + Math.round(w.kt) + " kt" };
  }

  // The bar itself (how the page shows these, keeps them current and fails closed) is the next PR of this lane.
  window.SalishPulse = { tide: tide, current: current, wind: wind };
})();
