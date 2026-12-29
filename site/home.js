// Home front door (master design 4.2, 4.3): the live Puget Sound pulse bar under the nav, and the hero's chart peek.
// Its facts come from the small `pulse` block of boot.json: a few hours of NOAA's tide and current curves, which this
// file reads at the page's own clock, so a tab left open keeps up with the water and fails closed once the curves run
// out (never a direction arrow from data over 2 h old; a wind reading only inside the window its feed states).
(function () {
  "use strict";
  var HOUR = 3600000, STALE = 2 * HOUR, STEADY_FT_HR = 0.1, RAD = Math.PI / 180, WIND_FUTURE_SKEW_MS = 5 * 60000;
  var liveGate = window.SalishLiveGate || (window.SalishLiveGate = {
    isTrulyLive: function (opts) {
      if (!opts || typeof opts !== "object") return false;
      var online = typeof opts.online === "boolean" ? opts.online
        : typeof opts.offline === "boolean" ? !opts.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var degraded = !!opts.degraded;
      var showingSaved = !!(opts.showingSaved || opts.cached || opts.fromCache);
      var fresh = typeof opts.freshWithinWindow === "boolean" ? opts.freshWithinWindow
        : typeof opts.fresh === "boolean" ? opts.fresh
        : typeof opts.stale === "boolean" ? !opts.stale
        : false;
      return !!(online && !degraded && !showingSaved && fresh);
    },
    statusLabel: function (opts) {
      var o = opts || {};
      var online = typeof o.online === "boolean" ? o.online
        : typeof o.offline === "boolean" ? !o.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var degraded = !!o.degraded;
      var showingSaved = !!(o.showingSaved || o.cached || o.fromCache);
      var stamp = o.stamp ? String(o.stamp) : "";
      if (!online || degraded) return stamp ? "Offline · last obs " + stamp : "OFFLINE";
      if (showingSaved) return stamp ? "Cached · " + stamp : "CACHED";
      return "LIVE";
    }
  });
  var isTrulyLive = liveGate.isTrulyLive;
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  var CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  function clock(t) { return CLOCK.format(t); }
  function compass(deg) {
    if (typeof deg !== "number" || !Number.isFinite(deg) || deg < 0 || deg > 360) return "";
    return COMPASS[Math.round((deg === 0 ? 0 : deg) / 22.5) % 16];
  }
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
  // At slack (now inside a slack's weak-current window from the feed, NOAA Table 4 via scripts/slack_window.py: the live map's own
  // test, app.js currentState) it names the turn. A slack without a window is never "Slack" here (fail closed).
  function current(pulse, now) {
    var cur = pulse && pulse.current;
    if (!cur || cur.status !== "ok") return null;
    var v = valueAt(cur.series, now);
    if (v == null) return null;
    var at = function (s) { return Date.parse(s.time_utc); };
    var slacks = (cur.slacks || []).filter(function (s) { return isFinite(at(s)); });
    var next = slacks.filter(function (s) { return at(s) > now; })[0] || null;
    var last = slacks.filter(function (s) { return at(s) <= now; }).pop() || null;
    var inWin = function (s) { var a = Date.parse(s && s.win_start_utc), b = Date.parse(s && s.win_end_utc); return isFinite(a) && isFinite(b) && now >= a && now <= b; };
    var turn = inWin(next) ? next : inWin(last) ? last : null;
    if (turn) {
      var then = turn && (turn.label === "before flood" ? flow(cur, "flood", v) : turn.label === "before ebb" ? flow(cur, "ebb", v) : null);
      return { arrow: "→", word: "Slack", at: turn ? clock(at(turn)) : "", then: then ? { word: then.word, dir: then.dir, deg: then.deg } : null };
    }
    var f = flow(cur, v < 0 ? "ebb" : "flood", v);
    if (f) f.slack = next ? clock(at(next)) : "";
    return f;
  }
  function wind(pulse, now, builtMs) {
    var w = pulse && pulse.wind, seen = w && Date.parse(w.observed_utc);
    // How old a reading may be is the wind feed's own number (fetch_live_obs.py stale_after_h, passed on by boot.json), the same
    // one the weather strip and the map's wind markers use; a feed that does not state it is not trusted. A reading dated after
    // the file that carries it was built (builtMs) cannot exist, so it is not a reading.
    var window_ = w && w.stale_after_h;
    if (!w || w.status !== "ok" || !(typeof window_ === "number" && isFinite(window_) && window_ > 0) || !isFinite(seen) || now - seen > window_ * HOUR
        || (isFinite(builtMs) && builtMs > 0 && seen > builtMs)) return null;
    if (seen > now + WIND_FUTURE_SKEW_MS || typeof w.kt !== "number" || !Number.isFinite(w.kt) || w.kt < 0) return null;
    var dir = compass(w.dir_deg);
    return { text: (dir ? dir + " " : "") + (Math.round(w.kt) + " kt") };
  }
  // An observation is named as one, apart from NOAA's predictions (AO-035): station · km from the picked water · time PT.
  // The distance only when both positions are known; the reading's own time, never the page's.
  function observed(w, from) {
    var parts = [w.name], km = from && w.lat != null && w.lon != null && isFinite(from.lat) && isFinite(from.lon)
      ? 6371 * Math.hypot((w.lon - from.lon) * RAD * Math.cos((w.lat + from.lat) / 2 * RAD), (w.lat - from.lat) * RAD) : null;
    if (km != null) parts.push((km < 10 ? km.toFixed(1) : Math.round(km)) + " km");
    parts.push(clock(Date.parse(w.observed_utc)) + " PT");
    return parts.join(" · ");
  }
  // The bar's badge: LIVE only beside a truly live observation the visitor can see (online, not degraded, not cached,
  // fresh within window); NOAA's predictions alone say PREDICTED (AO-035). Offline/cached/degraded always suppress LIVE.
  function badge(ok, generated, pred, obsShown, offline, opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    var isOffline = !!offline || !!o.degraded;
    var isCached = !!(o.cached || o.showingSaved || o.fromCache);
    if (!generated && !ok) return "NO DATA";
    if (isOffline) {
      if (!generated) return "NO DATA";
      var offStamp = o.obsStamp || (obsShown && o.stamp) || "";
      return offStamp ? "Offline · last obs " + offStamp : "OFFLINE";
    }
    if (isCached) {
      if (!generated) return "NO DATA";
      var cacheStamp = o.obsStamp || o.generatedStamp || o.stamp || "";
      return cacheStamp ? "Cached · " + cacheStamp : "CACHED";
    }
    if (isTrulyLive({ online: !offline, degraded: !!o.degraded, showingSaved: isCached, freshWithinWindow: !!(ok && obsShown) })) return "LIVE";
    return ok && pred ? "PREDICTED" : ok || !generated ? "NO DATA" : "STALE";
  }
  // The chart peek's compact pill (master design 4.3.2): the same two facts without the station names, as [text, class]
  // runs so the arrows take the bar's accent colour.
  function peek(t, c) {
    var r = t ? [[t.arrow, "arrow"], [" " + t.word + " " + t.height + " ft"]] : [["Tide direction unavailable", "off"]];
    r.push([" · ", "sep"]);
    if (!c) r.push(["Current unavailable", "off"]);
    else if (c.word === "Slack") { r.push([c.arrow, "arrow"], [" Slack" + (c.at ? " at " + c.at : "")]); if (c.then) r.push([" · then ", "sep"], [c.then.word]); }
    else r.push([c.arrow, "arrow"], [" " + c.word + " " + c.dir + " (" + c.deg + "°) " + c.kt + " kt"]);
    return r;
  }

  // ---- the bar ----
  window.SalishPulse = { tide: tide, current: current, wind: wind, observed: observed, badge: badge, peek: peek, isTrulyLive: isTrulyLive };
  var bar = document.querySelector(".pulse");
  if (!bar) return;
  var tideEl = bar.querySelector(".pulse-tide"), flowEl = bar.querySelector(".pulse-flow"), windEl = bar.querySelector(".pulse-wind");
  var peekEl = document.querySelector("#peekStatus");
  var liveEl = bar.querySelector(".pulse-live span"), spark = bar.querySelector(".pulse-spark");
  var line = spark.querySelector("path"), dot = spark.querySelector("circle");
  var pulse = null, generated = 0, fromCache = false, degraded = false, bootGen = 0, windStationHw = {};
  function fresh() { return generated > 0 && generated <= Date.now() + WIND_FUTURE_SKEW_MS && Date.now() - generated <= STALE; }
  function node(cls, text) { var n = document.createElement("span"); if (cls) n.className = "pulse-" + cls; if (text != null) n.textContent = text; return n; }
  function run(fact, extra) { var r = node("run" + (extra ? " " + extra : "")); fact.appendChild(r); return r; }
  function put(parent, cls, text) { var n = node(cls, text); parent.appendChild(n); return n; }
  function text(parent, s) { parent.appendChild(document.createTextNode(s)); }
  function head(r, f) { put(r, "arrow", f.arrow); text(r, " "); put(r, "word", f.word); }
  // The station that measured the current, as the tide's is named (issue #136: never a silent mismatch).
  // Under 1001 px there is no room for it in the bar, so there it stays in the tooltip.
  function station() {
    if (!pulse.current.spot) return;
    text(flowEl, " ");
    var r = run(flowEl, "pulse-station");
    put(r, "sep", "· ");
    text(r, pulse.current.spot);
  }
  function picked() { // the water picked in the planner, for the wind station's distance
    var o = document.querySelector("#planArea"), op = o && o.selectedOptions && o.selectedOptions[0];
    return op && op.dataset.lon ? { name: op.textContent, lon: +op.dataset.lon, lat: +op.dataset.lat } : null;
  }
  function paint() {
    var now = Date.now(), ok = fresh(), t = tide(ok ? pulse : null, now), c = current(ok ? pulse : null, now), w = wind(ok ? pulse : null, now, generated);
    var live = ok && (t || c), phone = !!(window.matchMedia && window.matchMedia("(max-width: 640px)").matches); // home.css hides the wind there
    var offline = typeof navigator !== "undefined" && navigator.onLine === false;
    var obsMs = w && pulse && pulse.wind ? Date.parse(pulse.wind.observed_utc) : NaN;
    var obsStamp = isFinite(obsMs) ? clock(obsMs) + " PT" : "";
    var genStamp = generated > 0 ? clock(generated) + " PT" : "";
    var windRowCached = !!(w && pulse && pulse.wind && pulse.wind.__fromCache);
    var windRowDegraded = !!(w && pulse && pulse.wind && pulse.wind.__degraded);
    var effCached = fromCache || windRowCached;
    var effDegraded = degraded || windRowDegraded;
    liveEl.textContent = badge(ok, generated, !!live, !!w && !phone, offline, {
      degraded: effDegraded,
      cached: effCached,
      showingSaved: effCached,
      obsStamp: obsStamp,
      generatedStamp: genStamp
    });
    bar.classList.toggle("is-stale", !live || offline || effDegraded || effCached);
    // The bar's wording follows 4.2; where each fact was measured sits in its tooltip.
    var src = [], from = picked(), obs = w ? observed(pulse.wind, from) : "";
    if (t) src.push("tide at " + pulse.tide.name);
    if (c) src.push("current at " + pulse.current.spot);
    bar.title = (src.length ? "NOAA predictions: " + src.join(" · ") : "") + (w ? (src.length ? " | " : "") + "Observed wind (NDBC): " + obs + (from && pulse.wind.lat != null ? " (km from " + from.name + ")" : "") : "");
    tideEl.textContent = ""; flowEl.textContent = ""; windEl.textContent = "";
    if (t) {
      head(run(tideEl), t);
      text(tideEl, " ");
      var r = run(tideEl);
      put(r, "sep", "· "); text(r, t.station + " " + t.height + " ft predicted");
      put(tideEl, "gap", " ·");
    } else put(tideEl, "off", "Tide direction unavailable");
    if (c) {
      r = run(flowEl);
      head(r, c);
      if (c.word === "Slack") {
        put(r, "at", " at");
        if (c.at) text(r, " " + c.at);
        text(r, " predicted"); // the qualifier sits beside the number at every width, never only in the hidden station run
        if (c.then) {
          text(flowEl, " ");
          r = run(flowEl);
          put(r, "sep", "· then "); put(r, "word", c.then.word); put(r, "toward", " toward");
          text(r, " " + c.then.dir + " (" + c.then.deg + "°)");
        }
        station();
      } else {
        put(r, "toward", " toward");
        text(r, " " + c.dir + " (" + c.deg + "°) " + c.kt + " kt predicted");
        station();
        if (c.slack) { text(flowEl, " "); r = run(flowEl); put(r, "sep", "· Slack "); put(r, "at", "at "); text(r, c.slack); }
      }
      if (w) put(flowEl, "gap", " ·");
    } else put(flowEl, "off", "Current unavailable");
    if (w) {
      text(run(windEl), "Observed " + w.text);
      text(windEl, " ");
      r = run(windEl, "pulse-station");
      put(r, "sep", "· "); text(r, obs);
    }
    if (peekEl) {
      peekEl.textContent = "";
      if (t || c) {
        peek(t, c).forEach(function (p) { peekEl.appendChild(node(p[1], p[0])); });
        peekEl.appendChild(node("sep", " · NOAA predictions"));
      }
    }
    // The hero's chart peek draws its current arrow from the same reading.
    window.dispatchEvent(new CustomEvent("salish:pulse", { detail: ok ? pulse : null }));
    // The sparkline is the same tide curve, six hours back and the next two and a half (the dot is now), as a 1.5 px line.
    var s = ok && pulse && pulse.tide && pulse.tide.status === "ok" ? pulse.tide.series : null;
    if (!s || s.length < 3) { spark.setAttribute("hidden", ""); return; }
    var t0 = Date.parse(s[0][0]), t1 = Date.parse(s[s.length - 1][0]), lo = Infinity, hi = -Infinity, hn = valueAt(s, now);
    s.forEach(function (p) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); });
    var x = function (ms) { return (ms - t0) / ((t1 - t0) || 1) * 160; }, y = function (ft) { return 21 - (ft - lo) / ((hi - lo) || 1) * 18; };
    line.setAttribute("d", s.map(function (p, i) { return (i ? "L" : "M") + x(Date.parse(p[0])).toFixed(1) + " " + y(p[1]).toFixed(1); }).join(""));
    dot.setAttribute("cx", x(now).toFixed(1)); dot.setAttribute("cy", y(hn == null ? s[s.length - 1][1] : hn).toFixed(1));
    spark.removeAttribute("hidden"); // an svg has no `hidden` property: the attribute itself has to go
  }
  function isCachedHeader(r) {
    var h = r && r.headers;
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" || h.get("X-Salish-Cached") === "1" || h.get("x-salish-cached") === "1";
  }
  function fetchBoot() {
    return fetch("./data/boot.json", { cache: "no-cache" }).then(function (r) {
      if (!r || !r.ok) return null;
      var cached = isCachedHeader(r);
      return r.json().then(function (b) {
        if (b && typeof b === "object") b.__fromCache = cached || !!b.__fromCache;
        return b;
      });
    }).catch(function () { return null; });
  }
  function load(once) {
    var myGen = ++bootGen;
    fetchBoot().then(function (b) {
      if (myGen !== bootGen) return;
      var now = Date.now();
      var gen = b && typeof b === "object" && !Array.isArray(b) ? Date.parse(b.generated_utc) || 0 : 0;
      var futureGen = gen > now + WIND_FUTURE_SKEW_MS;
      if (!b || gen <= 0 || futureGen) {
        degraded = true;
      } else {
        var nextPulse = b.pulse || null;
        var inCached = !!b.__fromCache;
        if (nextPulse && nextPulse.wind && typeof nextPulse.wind === "object") {
          var pw = nextPulse.wind;
          var pwOk = pw.status === "ok" && typeof pw.kt === "number" && Number.isFinite(pw.kt) && pw.kt >= 0;
          if (pwOk) {
            var pwSeen = Date.parse(pw.observed_utc || "");
            if (!isFinite(pwSeen) || pwSeen > now + WIND_FUTURE_SKEW_MS || pwSeen > gen) {
              nextPulse = Object.assign({}, nextPulse, { wind: { status: "unavailable" } });
            } else {
              var sid = pw.station_id || pw.name || "__default__";
              var hw = windStationHw[sid] || 0;
              var prevW = pulse && pulse.wind && typeof pulse.wind === "object" ? pulse.wind : null;
              var prevSid = prevW ? (prevW.station_id || prevW.name || "__default__") : "";
              if (hw > 0 && pwSeen < hw) {
                if (prevW && prevSid === sid) {
                  var rowCached = !!(prevW.__fromCache || fromCache || inCached);
                  var rowDeg = !!(prevW.__degraded || degraded);
                  nextPulse = Object.assign({}, nextPulse, { wind: Object.assign({}, prevW, { __fromCache: rowCached, __degraded: rowDeg }) });
                } else {
                  nextPulse = Object.assign({}, nextPulse, { wind: { status: "unavailable" } });
                }
              } else {
                windStationHw[sid] = pwSeen;
                nextPulse = Object.assign({}, nextPulse, { wind: Object.assign({}, pw, { __fromCache: inCached, __degraded: false }) });
              }
            }
          }
        }
        if (b.__fromCache) {
          if (gen > generated || !pulse) {
            pulse = nextPulse;
            generated = gen;
          }
          fromCache = true;
          degraded = false;
        } else if (gen >= generated || !pulse) {
          pulse = nextPulse;
          generated = gen;
          fromCache = false;
          degraded = false;
        } else {
          fromCache = true;
        }
      }
      paint();
      // The worker answers from its saved copy first and refreshes it behind the page; ask once more so a stale copy is not left showing.
      if (!once && !(fresh() && pulse && !fromCache && !degraded)) setTimeout(function () { if (myGen === bootGen) load(true); }, 4000);
    });
  }
  load();
  window.addEventListener("salish:plan", paint); // a new water: the wind station's distance is from it
  var mq = window.matchMedia && window.matchMedia("(max-width: 640px)");
  if (mq && mq.addEventListener) mq.addEventListener("change", paint); // the wind comes and goes with the width, and the badge with it
  setInterval(paint, 60000);
  setInterval(function () { if (!document.hidden) load(); }, 10 * 60000);
  window.addEventListener("offline", function () { bootGen++; degraded = true; paint(); });
  window.addEventListener("online", function () { load(); });
  window.addEventListener("salish:online", function () { load(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });
})();

// The trip planner answers on Home. A shared plan can restore choices, but never sets the live map's clock.
(function () {
  "use strict";
  var KEYS = ["mode", "target", "month", "area", "skill"], DEFAULT_SKILL = "weekend";
  // Older cached nav files use this fallback. Never copy waypoint data or a
  // private camera from the current address. The main serializer is nav.js.
  function planQuery(search, choice) {
    var q = new URLSearchParams(), source = new URLSearchParams(search || "");
    var tags = source.get("utm");
    if (tags && /^[a-z-]{1,30}$/i.test(tags)) q.set("utm", tags);
    if (source.get("from_map") === "1") q.set("from_map", "1");
    KEYS.forEach(function (k) {
      var v = choice && choice[k];
      if (typeof v === "string" && /^[a-z]+(?:-[a-z]+)*$/.test(v) && !(k === "skill" && v === DEFAULT_SKILL)) q.set(k, v);
    });
    return q.toString() ? "?" + q.toString() : "";
  }
  // Explicit trip links carry the displayed choices, including untouched defaults.
  // Global navigation keeps its original behavior of carrying only changed fields.
  function tripQuery(choice) {
    var q = new URLSearchParams(planQuery("", choice));
    var mode = q.get("mode");
    if (mode) q.set("activity", mode === "clam-beach" ? "clam" : mode === "pier" ? "shore" : mode);
    if (choice && /^(fresh|salt)$/.test(choice.water)) {
      q.set("water", choice.water);
      if (mode && mode !== "clam-beach") q.set("access", mode === "boat" ? "boat" : "shore");
      if (choice.water === "fresh") q.set("activity", "rivers");
    }
    if (choice && /^20\d\d-\d\d-\d\d$/.test(choice.date)) {
      var day = new Date(choice.date + "T00:00:00Z");
      var month = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")[day.getUTCMonth()];
      if (isFinite(+day) && day.toISOString().slice(0, 10) === choice.date && choice.month === month) q.set("date", choice.date);
    }
    return q.toString() ? "?" + q.toString() : "";
  }
  window.SalishHomePlan = { planQuery: planQuery, tripQuery: tripQuery };
  var form = document.querySelector(".plan");
  if (!form) return;
  var spine = window.SalishPlan, pick = form.querySelector("#planArea"), pills = [].slice.call(form.querySelectorAll(".plan-skill button"));
  var sel = { mode: form.querySelector("#planMode"), target: form.querySelector("#planTarget"), month: form.querySelector("#planMonth"), area: pick };
  if (form.querySelector("#planWater")) sel.water = form.querySelector("#planWater");
  var PACIFIC = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short" });
  // What the controls show when nothing says otherwise: the plates' choices, and the current month.
  var SHOWN = { water: "any", mode: "shore", target: "coho", month: function () { return PACIFIC.format(new Date()).toLowerCase(); }, area: "edmonds" };
  function value(k) {
    if (k !== "skill") return sel[k].value;
    var active = pills.find(function (b) { return b.getAttribute("aria-pressed") === "true"; });
    return active ? active.dataset.skill : DEFAULT_SKILL;
  }
  function show(p) { // the spine's plan onto the controls
    // A place from a shared link that this list does not offer is kept and shown by its name, not swapped for one of ours.
    if (p.area && !sel.area.querySelector('option[value="' + p.area + '"]')) {
      var words = p.area.split("-");
      sel.area.add(new Option(/^[a-z]/.test(p.area) ? words.map(function (w) { return w[0].toUpperCase() + w.slice(1); }).join(" ") : p.area, p.area));
    }
    for (var k in sel) sel[k].value = p[k] || (typeof SHOWN[k] === "function" ? SHOWN[k]() : SHOWN[k]);
    pills.forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.skill === p.skill ? "true" : "false"); });
  }
  function completeLinks() {
    var chart = form.querySelector("#tripMap"), lesson = form.querySelector("#planBook");
    if (!chart || !lesson) return;
    var choice = {};
    KEYS.forEach(function (k) { choice[k] = value(k); });
    if (sel.water) choice.water = sel.water.value;
    if (spine && spine.get) choice.date = spine.get().date;
    var result = form.querySelector("#tripResult");
    var q = result && !result.hidden ? tripQuery(choice) : "";
    // Preview defaults are suggestions. Only a displayed trip should take
    // precedence over the visitor's home water on the chart.
    function destination(page, hash) {
      if (q) return page + q + hash;
      return (spine && spine.url && spine.url(page + hash)) || page + hash;
    }
    chart.setAttribute("href", destination("./map", ""));
    chart.textContent = "Open chart near " + pick.selectedOptions[0].textContent + " →";
    // home-trip.js picks a chapter for the current target and method.
    if (/^#ch-(salt|rivers|lakes|rigs|species|coast)$/.test(lesson.hash)) {
      lesson.setAttribute("href", destination("./read.html", lesson.hash));
    }
    [].slice.call(document.querySelectorAll(".qa-chip[href], .reading-head a[href]")).forEach(function (link) {
      var start = link.getAttribute("href").split(/[?#]/)[0];
      if (start === "./read.html" || start === "./map") link.setAttribute("href", destination(start, link.hash));
    });
  }
  // Let the deferred trip calendar choose its chapter before copying the choices.
  document.addEventListener("DOMContentLoaded", function () {
    completeLinks();
    var toggle = form.querySelector("#showPlan");
    if (toggle) toggle.addEventListener("click", completeLinks);
    window.addEventListener("salish:plan", completeLinks);
  });
  // A cached nav.js may lack the trip helper. Keep the area-only fallback for that case.
  var root = new URL("./", location.href).pathname;
  function carry() {
    if (spine && spine.sync) { spine.sync(); return; }
    [].slice.call(document.querySelectorAll("a[href]")).forEach(function (a) {
      var u = new URL(a.getAttribute("href"), location.href), page = u.pathname.slice(root.length);
      if (u.origin !== location.origin || u.pathname.indexOf(root) || !(/^map(\.html)?$/.test(page) || a.id === "planBook")) return;
      a.setAttribute("href", "./" + page + planQuery(u.search, { area: picked.area ? value("area") : "" }) + u.hash);
    });
  }
  if (spine) window.addEventListener("salish:plan", carry);
  var picked = {}; // what the visitor chose, key by key: what the controls merely show is not written until it is chosen
  function commit(k) {
    picked[k] = value(k);
    if (spine) { var change = {}; change[k] = picked[k];
      if (k === "water") change.mode = picked[k] === "fresh" && value("mode") === "clam-beach" ? "shore" : value("mode");
      spine.set(change); show(spine.get()); return; } // the spine rewrites the address and every link
    // Keep the five controls with this Home entry, including the skill buttons that browsers do not restore.
    // No extra Back step, shared storage or planning filters on the Live Map.
    var snapshot = {};
    KEYS.forEach(function (key) { snapshot[key] = value(key); });
    try { history.replaceState(Object.assign({}, history.state, { salishHome: snapshot }), ""); } catch (e) { /* native form restoration still works */ }
    carry();
    window.dispatchEvent(new CustomEvent("salish:plan", { detail: picked }));
  }
  Object.keys(sel).forEach(function (k) { sel[k].addEventListener("change", function () { commit(k); }); });
  pills.forEach(function (b) {
    b.addEventListener("click", function () {
      pills.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      commit("skill");
    });
  });
  if (spine) show(spine.get()); else sel.month.value = SHOWN.month();
  carry();
  // Back may restore form values silently. Read the actual controls after restoration, including the month.
  function restore() {
    if (spine && spine.sync) {
      var plan = spine.get();
      if (KEYS.some(function (k) { return value(k) !== plan[k]; })) {
        show(plan);
        window.dispatchEvent(new CustomEvent("salish:plan", {detail:plan}));
      }
      carry();
      completeLinks();
      return;
    }
    var restored = false;
    var saved = !spine && window.history && history.state && history.state.salishHome;
    if (saved && KEYS.some(function (k) { return value(k) !== saved[k]; })) {
      show(saved);
      restored = true;
    }
    KEYS.forEach(function (k) {
      var fallback = k === "skill" ? DEFAULT_SKILL : k === "month" ? SHOWN.month() : SHOWN[k];
      if (value(k) !== (picked[k] || fallback)) { picked[k] = value(k); restored = true; }
    });
    if (restored) window.dispatchEvent(new CustomEvent("salish:plan", { detail: picked }));
    carry();
    completeLinks();
  }
  window.addEventListener("pageshow", function () {
    restore();
    if (window.setTimeout) setTimeout(restore, 0);
  });
})();

// The hero's chart peek (master design 4.3.2). Its window is cut from the generated chart (make_home_chart.py: 1000 x 2568
// units over the central Sound) at one scale, about 50 m a pixel, so the lines, the ping and its place name keep their size
// on any panel. The ping, the name and the link's label follow the plan; the pill and the current arrow come from the pulse
// bar's reading, the arrow standing at the station that measured it.
(function () {
  "use strict";
  var RAD = Math.PI / 180, W = 1000, H = 2568, UNITS = 1.2, TOP = Math.asinh(Math.tan(48.20 * RAD));
  var K = W / ((-122.25 + 122.80) * RAD);
  function at(lon, lat) { return [(lon + 122.80) * RAD * K, (TOP - Math.asinh(Math.tan(lat * RAD))) * K]; }
  // The window's top-left corner: the place sits 68 % across (30 % on the Kitsap shore, so the water east of it shows)
  // and 30 % down (72 % in the south Sound), kept inside the chart.
  function corner(x, y, w, h, lon, lat) {
    return [Math.max(0, Math.min(W - w, x - w * (lon < -122.55 ? 0.3 : 0.68))), Math.max(0, Math.min(H - h, y - h * (lat < 47.45 ? 0.72 : 0.3)))];
  }
  window.SalishPeek = { at: at, corner: corner, UNITS: UNITS };
  var svg = document.querySelector("#peekSvg");
  if (!svg) return;
  var pick = document.querySelector("#planArea"), ping = document.querySelector("#peekPing"), name = document.querySelector("#peekName");
  var link = document.querySelector("#peekMap"), flow = document.querySelector("#peekFlow");
  var ring = ping.querySelector(".peek-ring"), dot = ping.querySelector(".peek-dot"), arrow = flow.querySelector("path");
  var inBtn = document.querySelector("#peekIn"), outBtn = document.querySelector("#peekOut");
  var level = 0, pulse = null;
  function frame() {
    var o = pick.selectedOptions[0], b = svg.parentElement.getBoundingClientRect();
    if (!o || !b.width) return;
    if (!o.dataset.lon) { // a place from a shared link with no chart position here: the window stays, the ping and its name go
      ping.setAttribute("hidden", "");
      name.setAttribute("hidden", "");
      link.setAttribute("aria-label", "Open the live map");
      return;
    }
    ping.removeAttribute("hidden");
    name.removeAttribute("hidden");
    // About 50 m a pixel; one step in is 25 m and one step out 100 m, as far as the chart allows.
    var fit = Math.min(W / b.width, H / b.height), base = Math.min(UNITS, fit);
    var u = level < 0 ? Math.min(base * 2, fit) : base * Math.pow(2, -level);
    var w = Math.round(b.width * u), h = Math.round(b.height * u);
    var p = at(+o.dataset.lon, +o.dataset.lat), c = corner(p[0], p[1], w, h, +o.dataset.lon, +o.dataset.lat);
    svg.setAttribute("viewBox", c[0].toFixed(1) + " " + c[1].toFixed(1) + " " + w + " " + h);
    ping.setAttribute("transform", "translate(" + p[0].toFixed(1) + " " + p[1].toFixed(1) + ")");
    // The ping and its name stay 20 px and 13 px at every zoom.
    ring.setAttribute("r", (10 * u).toFixed(1));
    dot.setAttribute("r", (2.5 * u).toFixed(1));
    name.textContent = o.textContent;
    name.style.fontSize = (13.3 * u).toFixed(1) + "px";
    name.style.strokeWidth = (5 * u).toFixed(1) + "px";
    // The name sits to the right of the ping unless it would run off the chart's edge.
    var right = p[0] + 16 * u + name.getComputedTextLength() < c[0] + w;
    name.setAttribute("text-anchor", right ? "start" : "end");
    name.setAttribute("x", (p[0] + (right ? 16 * u : -16 * u)).toFixed(1));
    name.setAttribute("y", (p[1] + 4 * u).toFixed(1));
    var destination = new URL(link.getAttribute("href"), location.href);
    link.setAttribute("aria-label", "Open the live map" + (destination.searchParams.get("area") === o.value ? " near " + o.textContent : ""));
    // The current arrow stands where the current was measured, while that station is in view and the reading is fresh.
    var cur = pulse && pulse.current, f = cur && window.SalishPulse.current(pulse, Date.now()), s = cur && at(cur.lon, cur.lat);
    var show = !!f && f.deg != null && s[0] > c[0] && s[0] < c[0] + w && s[1] > c[1] && s[1] < c[1] + h;
    if (show) {
      flow.setAttribute("transform", "translate(" + s[0].toFixed(1) + " " + s[1].toFixed(1) + ") scale(" + u.toFixed(3) + ")");
      arrow.setAttribute("transform", "rotate(" + f.deg + ")");
      flow.querySelector("title").textContent = "Current at " + cur.spot + ": " + f.word.toLowerCase() + " toward " + f.dir + " (" + f.deg + "°), " + f.kt + " kt";
      flow.removeAttribute("hidden");
    } else flow.setAttribute("hidden", "");
    inBtn.disabled = level === 1;
    outBtn.disabled = level === -1 || (level === 0 && fit <= base + 1e-9);
  }
  window.addEventListener("salish:pulse", function (e) { pulse = e.detail; frame(); });
  window.addEventListener("salish:plan", frame);
  inBtn.addEventListener("click", function () { level = Math.min(1, level + 1); frame(); });
  outBtn.addEventListener("click", function () { level = Math.max(-1, level - 1); frame(); });
  new ResizeObserver(frame).observe(svg.parentElement);
  frame();
})();
