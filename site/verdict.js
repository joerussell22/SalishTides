// The "Today" verdict (Run 3 lane R1-B, DESIGN.md §25.3): the answer at the top of What's Hot, on screen without a tap on every size.
// Built only from what the drawer already shows: the slack at the home-water current station (NOAA CO-OPS predictions) and the NWS
// wind. Nothing is scored. A missing or stale input is named, never guessed, and each input's age is shown.
(function () {
  "use strict";
  var HOUR = 3600000, DAY = 24 * HOUR;
  var liveGate = window.SalishLiveGate || (window.SalishLiveGate = {});
  if (typeof liveGate.isTrulyLive !== "function") {
    liveGate.isTrulyLive = function (opts) {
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
    };
  }
  if (!liveGate._statusV2) {
    liveGate.statusLabel = function (opts) {
      var o = (opts && typeof opts === "object") ? opts : {};
      var online = typeof o.online === "boolean" ? o.online
        : typeof o.offline === "boolean" ? !o.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var degraded = !!o.degraded;
      var showingSaved = !!(o.showingSaved || o.cached || o.fromCache);
      var explicitStale = o.freshWithinWindow === false || o.fresh === false || o.stale === true;
      var fresh = typeof o.freshWithinWindow === "boolean" ? o.freshWithinWindow
        : typeof o.fresh === "boolean" ? o.fresh
        : typeof o.stale === "boolean" ? !o.stale
        : false;
      var stamp = o.stamp ? String(o.stamp) : "";
      if (!online || degraded) {
        if (explicitStale) return stamp ? "Offline · stale · last obs " + stamp : "OFFLINE · STALE";
        return stamp ? "Offline · last obs " + stamp : "OFFLINE";
      }
      if (showingSaved) {
        if (explicitStale) return stamp ? "Cached · stale · " + stamp : "CACHED · STALE";
        return stamp ? "Cached · " + stamp : "CACHED";
      }
      if (!fresh) return stamp ? "Stale · " + stamp : "STALE";
      return "LIVE";
    };
    liveGate._statusV2 = true;
  }
  var isTrulyLive = liveGate.isTrulyLive, liveStatusLabel = liveGate.statusLabel;
  function parseIsoMs(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
    if (typeof v !== "string" || !v.trim()) return NaN;
    if (window.SalishTime && typeof window.SalishTime.parse === "function") return window.SalishTime.parse(v);
    var ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : NaN;
  }
  // Anglers' lingo (DESIGN.md §25.11). Each term in the line carries a `Term ?` badge (§25.9) that opens this one line.
  var TERM = {
    slack: "At predicted slack the horizontal current is near zero. The slack fishing window runs 30 minutes before and after that time. The estimate for weak current varies with the station and flow. Actual conditions can differ.",
    "the turn": "The turn is the change between ebb and flood. High and low tide describe water height and can occur at different times.",
    ebb: "An ebb current flows out toward the sea. Before ebb marks the predicted slack before this current begins.",
    flood: "A flood current flows in from the sea. Before flood marks the predicted slack before this current begins."
  };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // Pacific clock text through the shared time machine (time.js); the plain-browser form only if that script failed to load.
  var PT = { timeZone: "America/Los_Angeles" };
  function clock(ms) { return window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) : new Date(ms).toLocaleString("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, PT)); }
  function dayKey(ms) { var p = window.SalishTime && window.SalishTime.pt ? window.SalishTime.pt(ms) : null; return p ? p.y * 10000 + p.m * 100 + p.d : new Date(ms).toLocaleDateString("en-CA", PT); }
  // "2:47 PM", or "Fri 2:47 PM" when the moment is not on the day it is compared with.
  function stamp(ms, ref) {
    return dayKey(ms) === dayKey(ref) ? clock(ms) : new Date(ms).toLocaleString("en-US", Object.assign({ weekday: "short" }, PT)) + " " + clock(ms);
  }
  // "2:47–4:47 PM" when both ends share a half-day, "10:52 PM–12:52 AM" across midnight (the half-day change says so),
  // else "Thu 2:47–Fri 4:47 PM".
  function span(a, b, ref) {
    var sa = stamp(a, ref), sb = stamp(b, ref);
    var same = sa.slice(-2) === sb.slice(-2) && sa.split(" ").length === sb.split(" ").length; // same half-day, and the day is said once
    if (same) return sa.slice(0, -3) + "\u2013" + sb.split(" ").slice(sa.split(" ").length - 2).join(" ");
    return sa + "\u2013" + (sa.slice(-2) === "PM" && sb.slice(-2) === "AM" ? clock(b) : sb);
  }
  function fishingWindow(e) {
    var S = window.SalishSlack;
    return S && typeof S.fishingWindow === "function" ? S.fishingWindow(e) : null;
  }
  function turnTime(e) {
    return e && e.type === "slack" && typeof e.time_utc === "string" ? Date.parse(e.time_utc) : NaN;
  }
  // Keep the current fishing window through its end, independent of the
  // station's variable weak-current estimate. Never select a tide event.
  function slackEvent(st, now) {
    var next = null, best = null;
    if (!st || (st.status && st.status !== "ok") || !Array.isArray(st.events)) return null;
    st.events.forEach(function (e) {
      var t = turnTime(e);
      if (!Number.isFinite(t)) return;
      var w = fishingWindow(e);
      if (t >= now && (!next || t < turnTime(next))) next = e;
      if (w && now >= w[0] && now <= w[1] && (!best || Math.abs(t - now) < Math.abs(turnTime(best) - now))) best = e;
    });
    return best || next;
  }
  function badge(term) { return '<button type="button" class="gl" data-term="' + term + '" aria-expanded="false" aria-label="What does ' + term + ' mean?">?</button>'; }

  // The line, from inputs that are already resolved. Pure: no DOM, no clock of its own. slack is "loading" | "failed" | null (no current
  // station in this view) | { ev: the slack event or null }; windText is SalishWeather.formatWind's string, "" when there is no wind to show.
  function build(i) {
    var o = { when: "", dir: "", station: "", wind: "", age: "", text: "" }, s = i.slack, now = i.now, sk, age = [];
    var wallNow = Date.now();
    var online = i.offline != null ? !i.offline : (typeof navigator === "undefined" || navigator.onLine !== false);
    var predCached = !!(i.predCached || i.cached || i.showingSaved);
    var predDegraded = !!(i.degraded || i.predDegraded);
    var windCached = !!(i.windCached || i.windFromCache);
    var windDegraded = !!(i.degraded || i.windDegraded);
    var windUpdatedValid = typeof i.windUpdated === "number" && Number.isFinite(i.windUpdated);
    var windFuture = windUpdatedValid && i.windUpdated > wallNow;
    var windFresh = windUpdatedValid && !windFuture && (wallNow - i.windUpdated <= DAY);
    var predAtValid = typeof i.predAt === "number" && Number.isFinite(i.predAt);
    var predFuture = predAtValid && i.predAt > wallNow;
    var predStale = !!i.predStale || (predAtValid && (predFuture || wallNow - i.predAt > DAY));
    var predFresh = predAtValid && !predStale;
    var windInputOk = i.windState !== "loading" && !!i.windText && !windDegraded && !windCached && windFresh;
    var slackLive = isTrulyLive({
      online: online,
      degraded: predDegraded || windDegraded,
      showingSaved: predCached || windCached,
      freshWithinWindow: !!i.live && predFresh && windInputOk
    });
    function windAgeTag() {
      if (!i.windText) return "";
      if (i.windDegraded && i.windAsOf) {
        if (windFresh) return "";
        return windUpdatedValid && !windFuture ? "NWS " + stamp(i.windUpdated, wallNow) + " · stale" : "NWS time unverified";
      }
      var wLive = isTrulyLive({
        online: online,
        degraded: windDegraded,
        showingSaved: windCached,
        freshWithinWindow: windFresh
      });
      if (wLive) return "NWS " + stamp(i.windUpdated, wallNow);
      if (windUpdatedValid && !windFuture) {
        return liveStatusLabel({
          online: online,
          degraded: windDegraded,
          showingSaved: windCached,
          freshWithinWindow: windFresh,
          stamp: stamp(i.windUpdated, wallNow)
        });
      }
      if (!online || windDegraded) return "Offline · NWS time unverified";
      if (windCached) return "Cached · NWS time unverified";
      return "Stale · NWS time unverified";
    }
    if (s === "overview") {
      var isReg = i.overviewLevel === "region";
      o.when = isReg ? "Pick a place or zoom in" : "Pick a region";
      o.text = isReg ? "Region overview: pick a place or zoom in" : "Washington overview: pick a region";
      return o;
    }
    // SalishWeather.day() supplies the NWS grid for the viewed day. Buoy
    // observations belong to the live weather strip, never to this forecast.
    o.wind = i.windState === "loading" ? "Wind loading" : i.windText ? "NWS daily wind forecast " + esc(i.windText) : "Wind unavailable";
    if (!i.live) age.push("At " + stamp(now, wallNow));
    if (s === "freshwater") {
      var fwName = (i.home && i.home.name) ? i.home.name + " · freshwater" : "Freshwater";
      o.when = esc(fwName);
      if (!i.windText && (!online || i.degraded)) age.push("Offline");
      var fwNAge = age.length;
      var fwTag = windAgeTag();
      if (fwTag) age.push(fwTag);
      var fwWind = o.wind;
      if (age.length > fwNAge) o.wind += " · " + esc(age[fwNAge]);
      o.age = esc(age.slice(0, fwNAge).join(" · "));
      o.text = fwName + " (no tide or current slack) · " + fwWind + (age.length ? " · " + age.join(" · ") : "");
      return o;
    }
    if (s === "loading") { o.when = '<span class="st-skel st-skel-v" aria-hidden="true"></span><span class="vh">Loading next slack</span>'; sk = "Loading next slack"; }
    else if (s === "failed") sk = o.when = "Slack unavailable";
    else if (!s) sk = o.when = "No current station in view";
    else if (!Number.isFinite(turnTime(s.ev))) sk = o.when = "No slack in loaded predictions";
    else {
      var t = turnTime(s.ev), w = fishingWindow(s.ev), lab = s.ev.label;
      var active = w && now >= w[0] && now <= w[1];
      var prefix = w ? "Slack fishing window " + span(w[0], w[1], now) + (active && slackLive ? " · now" : "") + " · " : "";
      sk = prefix + (t > now ? "Next slack " + stamp(t, now) + " predicted" : "Predicted slack " + stamp(t, now));
      o.when = esc(sk) + badge("slack");
      if (lab === "before ebb" || lab === "before flood") {
        o.dir = lab + badge(lab.slice(7));
        sk += ", " + lab;
      }
      var a = Date.parse(s.ev.win_start_utc), b = Date.parse(s.ev.win_end_utc);
      if (a <= t && t <= b && a < b) {
        var weak = "Estimated weak current " + span(a, b, now);
        o.dir += (o.dir ? " · " : "") + esc(weak);
        sk += " · " + weak;
      }
    }
    if (i.prediction && s && Number.isFinite(turnTime(s.ev))) {
      var depth = typeof i.depth === "number" && isFinite(i.depth) ? " at " + i.depth + " ft" : " · depth unavailable";
      sk += depth; o.when += esc(depth);
    }
    if (i.home && i.home.name) {
      sk += " at " + i.home.name;
      var name = '<span class="v-name">' + esc(i.home.name) + "</span>";
      // A station name is a tap target only when the station card it opens has its data (fail closed: plain text otherwise).
      o.station = i.link && i.home.id
        ? '<button type="button" class="tap-link v-link" data-tap-station="' + esc(i.home.id) + '" aria-label="Open ' + esc(i.home.name) + ' station card">' + name + "</button>"
        : '<span class="v-link">' + name + "</span>";
    }
    if (predAtValid) {
      if (predFuture) age.push((!online || predDegraded ? "Offline · " : predCached ? "Cached · " : "") + "NOAA time unverified · stale");
      else if (predStale) {
        if (!online || predDegraded) age.push("Offline · NOAA " + stamp(i.predAt, wallNow) + " \u00b7 stale");
        else if (predCached) age.push("Cached · NOAA " + stamp(i.predAt, wallNow) + " \u00b7 stale");
        else age.push("NOAA " + stamp(i.predAt, wallNow) + " \u00b7 stale");
      } else if (!online || predDegraded) age.push("Offline · NOAA prediction " + stamp(i.predAt, wallNow));
      else if (predCached) age.push(liveStatusLabel({ online: online, degraded: false, showingSaved: true, freshWithinWindow: true, stamp: stamp(i.predAt, wallNow) }));
      else age.push("NOAA " + stamp(i.predAt, wallNow));
    } else if (!online || predDegraded) {
      age.push("Offline");
    } else if (predCached) {
      age.push("Cached");
    } else if (s && typeof s === "object" && Number.isFinite(turnTime(s.ev))) {
      age.push("NOAA time unverified");
    }
    // Saved wind already says when it was saved; a fresh forecast only says when NWS issued it.
    // The forecast's NWS time rides with the wind (#220 v2: the map's wind pill is the one wind readout, so the line's
    // wind and its NWS time are hidden together on /map); the spoken line keeps both.
    var nAge = age.length;
    var wTag = windAgeTag();
    if (wTag) age.push(wTag);
    var wind = o.wind;
    if (age.length > nAge) o.wind += " \u00b7 " + esc(age[nAge]);
    o.age = esc(age.slice(0, nAge).join(" \u00b7 "));
    o.text = sk + " \u00b7 " + wind + (age.length ? " \u00b7 " + age.join(" \u00b7 ") : "");
    return o;
  }

  var el = {}, box = document.getElementById("verdict");
  ["when", "dir", "station", "wind", "age"].forEach(function (k) { el[k] = document.getElementById("verdict" + k.charAt(0).toUpperCase() + k.slice(1)); });
  function isFreshMode() {
    var d = typeof document !== "undefined" && document.documentElement && document.documentElement.dataset;
    return !!(d && (d.stWater === "fresh" || d.stActivity === "rivers"));
  }
  function read() {
    var T = window.SalishTime, now = T && T.now ? T.now() : Date.now();
    var pred = window.SalishPredictions, home = window.SalishHome, W = window.SalishWeather, day = W && W.day ? W.day() : null;
    var strip = document.getElementById("wxStrip"), noForecast = strip && (strip.hidden || strip.querySelector(".wx-off"));
    var ov = window.SalishOverview;
    var overviewActive = !!(ov && typeof ov.isActive === "function" && ov.isActive());
    var overviewLevel = overviewActive && typeof ov.getLevel === "function" ? ov.getLevel() : null;
    var ovTarget = ov && typeof ov.getTarget === "function" ? ov.getTarget() : null;
    var freshMode = isFreshMode();
    var freshwater = !overviewActive && (
      freshMode ||
      (ovTarget && (ovTarget.is_marine === false || /^(river|lake|pond|reservoir|freshwater)$/i.test(String(ovTarget.water_type || "")))) ||
      !!(home && (home.inland === true || /^(river|lake|pond|reservoir|freshwater)$/i.test(String(home.water_type || ""))))
    );
    var st = pred && home && home.id ? pred.currents && pred.currents[home.id] : null;
    var state = st && window.SalishCurrentState ? window.SalishCurrentState(home.id, now) : null;
    var effectiveHome = (freshMode && home && !home.inland)
      ? { id: null, name: "Rivers & Lakes", inland: true }
      : (home || (ovTarget ? { id: null, name: ovTarget.name || "", inland: ovTarget.is_marine === false } : null));
    var i = { now: now, prediction: !!st, depth: st && st.depth_ft, live: !T || T.live(), home: effectiveHome, link: !!pred, slack: null, overviewLevel: overviewLevel, windState: "ready", windText: "",
      windDegraded: false, windCached: false, windAsOf: "", windUpdated: NaN, predAt: NaN, predStale: false,
      offline: typeof navigator !== "undefined" && navigator.onLine === false, predCached: !!(pred && pred.__fromCache) };
    if (overviewActive) i.slack = "overview";
    else if (freshwater) i.slack = "freshwater";
    else if (!pred) i.slack = window.SalishPredictionsFailed ? "failed" : "loading";
    else if (home && home.id) i.slack = !st || !state || state.phase === "none" || (state.unknown && !Number.isFinite(state.speed)) ? "failed" : { ev: slackEvent(st, now) };
    // The strip is hidden for a viewed day past the NWS grid, and says so itself when there is no forecast here.
    if (!W || (!day && !noForecast)) i.windState = "loading";
    else if (day) {
      i.windText = W.formatWind ? W.formatWind(day) : "";
      i.windDegraded = !!day.degraded; i.windCached = !!(day.cached || day.fromCache || day.windCached); i.windAsOf = day.asOf || ""; i.windUpdated = parseIsoMs(day.updated || "");
    }
    if (pred) { i.predAt = parseIsoMs(pred.generated_utc || ""); i.predStale = !isFinite(i.predAt) || i.predAt > Date.now() || Date.now() - i.predAt > DAY; }
    return i;
  }
  function set(node, html, hideWhenEmpty) {
    var next = html || "";
    if (!node || (node._v === next && node.innerHTML === next && node.hidden === !!(hideWhenEmpty && !next))) return;
    node._v = next; node.innerHTML = next; node.hidden = !!(hideWhenEmpty && !next);
  }
  // Rows are not elements, so after layout: mark what starts a row (no dot before it) and rows that already hold a 44 px control
  // (the badge there can be 44 px itself; on a text-only row it borrows the space above and below). The direction's own height
  // depends on that mark, so it is left out of the row's height.
  function layout() {
    var line = null, all = [];
    for (var n = box && box.firstElementChild; n; n = n.nextElementSibling) {
      if (n.hidden) continue;
      var r = n.getBoundingClientRect();
      if (!line || r.top >= line.bottom - 1) all.push(line = { items: [], bottom: r.bottom, h: 0 });
      line.bottom = Math.max(line.bottom, r.bottom); line.items.push(n);
      if (n !== el.dir) line.h = Math.max(line.h, r.height);
    }
    all.forEach(function (l) { l.items.forEach(function (n, k) { n.classList.toggle("v-first", !k); n.classList.toggle("v-tall", l.h >= 44); }); });
  }
  // The sheet's empty-state hint (discover.js) must stay whole in the phone peek, which the line now fills: while it shows on a phone it
  // moves into the header under the answer row (.v-hint in app.css: the line keeps that row only, the chips sit below).
  function hintPlace() {
    var head = box && box.parentNode, sheet = head && head.parentNode, de = sheet && sheet.querySelector(".de");
    var inHead = !!de && !de.hidden && window.innerWidth < 900;
    if (!de || de.parentNode === (inHead ? head : sheet)) return;
    (inHead ? head : sheet).insertBefore(de, inHead ? null : head.nextSibling);
    head.classList.toggle("v-hint", inHead); layout(); if (window.SalishSheet) window.SalishSheet.measure();
  }
  function paint() {
    if (!el.when) return;
    var freshMode = isFreshMode();
    if (box) box.hidden = freshMode;
    var v = build(read());
    set(el.when, v.when); set(el.dir, v.dir, true); set(el.station, v.station, true); set(el.wind, v.wind); set(el.age, v.age, true);
    if (box) box.setAttribute("aria-label", v.text);
    if (openBtn && (freshMode || !document.contains(openBtn))) closePop(); // its button was re-rendered or hidden
    if (!freshMode) layout();
  }

  // ---- the `Term ?` badge's one-line popover (§25.9). One shared box on the body, so the sheet's overflow never clips it. ----
  var pop = null, openBtn = null;
  function closePop(focus) {
    if (!openBtn) return;
    var b = openBtn; openBtn = null; pop.hidden = true;
    b.setAttribute("aria-expanded", "false"); b.removeAttribute("aria-describedby"); if (focus) b.focus();
  }
  function openPop(btn) {
    closePop();
    if (!pop) { pop = document.createElement("div"); pop.className = "gl-pop"; pop.id = "glPop"; pop.setAttribute("role", "tooltip"); document.body.appendChild(pop); }
    pop.textContent = TERM[btn.getAttribute("data-term")] || "";
    pop.hidden = false; openBtn = btn; btn.setAttribute("aria-expanded", "true"); btn.setAttribute("aria-controls", "glPop"); btn.setAttribute("aria-describedby", "glPop");
    var r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, dock = document.getElementById("phoneDock");
    var below = innerHeight - (dock ? dock.offsetHeight : 0) - r.bottom - 8, above = r.top - 8, under = below >= h && below >= above;
    pop.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + "px";
    pop.style.top = (under ? r.bottom + 8 : Math.max(56, r.top - 8 - h)) + "px";
  }
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest(".gl[data-term]") : null;
    if (!t || t === openBtn) closePop(!!t); else openPop(t); // a click elsewhere closes; a second click on the badge toggles
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && openBtn) { e.stopPropagation(); closePop(true); } }, true);
  document.addEventListener("focusin", function (e) { if (openBtn && e.target !== openBtn) closePop(); });
  window.addEventListener("resize", function () { closePop(); layout(); hintPlace(); });
  if (box && window.MutationObserver) new MutationObserver(hintPlace).observe(box.parentNode.parentNode, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden"] }); // the hint comes and goes

  ["salish:predictions", "salish:predictions-failed", "salish:home", "salish:activity", "salish:overview", "salish:weather", "salish:time", "salish:timechange", "salish:online", "online", "offline"].forEach(function (n) { window.addEventListener(n, paint); });
  var strip = document.getElementById("wxStrip"); // the weather strip repainting without an event (another day viewed, no forecast)
  if (window.MutationObserver && strip) new MutationObserver(paint).observe(strip, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  if (typeof setInterval === "function") setInterval(paint, 60000); // Refresh the fishing interval when the clock crosses its boundary.
  paint();
  window.SalishVerdict = { build: build, paint: paint, badge: badge, TERM: TERM, span: span, slackEvent: slackEvent, isTrulyLive: isTrulyLive };
})();
