// MAP-1a: activity presets and the Live Now / Species & Seasons switch.
// URL and st_activity track choices. Layer switches stay editable.
(function (root, factory) {
  "use strict";
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.SalishModes = api; api.boot(); }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var ACT_KEY = "st_activity";
  var ACTIVITIES = [
    { id: "shore", label: "Shore" },
    { id: "boat", label: "Boat" },
    { id: "rivers", label: "Rivers & Lakes" },
    { id: "crab", label: "Crab" },
    { id: "clam", label: "Clam" }
  ];
  var VIEWS = [
    { id: "live", label: "Live Now", glyph: "●", short: "Live" },
    { id: "seasons", label: "Species & Seasons", glyph: "◈", short: "Seasons" }
  ];
  var DEFAULT_ACTIVITY = "boat", DEFAULT_VIEW = "live";
  // Home's planner writes ?mode= (shore | pier | boat | clam-beach); other spellings people type are accepted too.
  var ALIASES = { pier: "shore", "clam-beach": "clam", clams: "clam", shellfish: "clam", oyster: "clam", "rivers-lakes": "rivers",
    river: "rivers", lakes: "rivers", lake: "rivers", freshwater: "rivers", crabbing: "crab" };

  // Activity -> Layers-panel switches (app.js layerKeyOf keys; true = on). A layer not named here is never touched:
  // it stays the angler's choice. scripts/test_map_1a.mjs checks every key against the site.
  var LAYERS = {
    shore: { pier: true, beach: true, maLayer: true, currents: true, depth: true,
      launch: false, hsLayer: false, shLayer: false, stLayer: false, wLayer: false },
    boat: { hsLayer: true, launch: true, currents: true, depth: true, maLayer: true,
      pier: false, beach: false, shLayer: false, stLayer: false, wLayer: false },
    rivers: { wLayer: true, stLayer: true,
      maLayer: false, currents: false, depth: false, shLayer: false, launch: false, pier: false, beach: false, hsLayer: false },
    crab: { pier: true, launch: true, currents: true, maLayer: true, depth: true,
      beach: false, hsLayer: false, shLayer: false, stLayer: false, wLayer: false },
    clam: { beach: true, shLayer: true,
      launch: false, pier: false, hsLayer: false, maLayer: false, currents: false, depth: false, stLayer: false, wLayer: false }
  };

  function has(list, id) { return list.some(function (x) { return x.id === id; }); }
  function normActivity(v) {
    if (v == null) return null;
    v = String(v).trim().toLowerCase();
    if (ALIASES[v]) v = ALIASES[v];
    return has(ACTIVITIES, v) ? v : null;
  }
  function normView(v) {
    if (v == null) return null;
    v = String(v).trim().toLowerCase();
    if (v === "season" || v === "species") v = "seasons";
    return has(VIEWS, v) ? v : null;
  }
  function params(search) {
    return new URLSearchParams(String(search || "").replace(/^\?/, ""));
  }
  // Pure: ?activity= wins, then Home's ?mode=, then localStorage, then Boat. ?view= is live unless it says seasons.
  function readState(search, stored) {
    var q = params(search);
    var fromUrl = normActivity(q.get("activity")) || normActivity(q.get("mode"));
    return {
      activity: fromUrl || normActivity(stored) || DEFAULT_ACTIVITY,
      view: normView(q.get("view")) || DEFAULT_VIEW,
      fromUrl: !!fromUrl
    };
  }
  // Pure: `search` with activity and view written in; every other parameter is kept as it was.
  function writeSearch(search, state) {
    var q = params(search);
    var a = normActivity(state && state.activity), v = normView(state && state.view);
    if (a) q.set("activity", a); else q.delete("activity");
    if (v && v !== DEFAULT_VIEW) q.set("view", v); else q.delete("view");
    var s = q.toString();
    return s ? "?" + s : "";
  }
  // Pure: which switches an activity sets, as a fresh copy.
  function layersFor(activity) {
    var t = LAYERS[normActivity(activity) || DEFAULT_ACTIVITY], out = {};
    for (var k in t) out[k] = t[k];
    return out;
  }

  var api = { ACTIVITIES: ACTIVITIES, VIEWS: VIEWS, LAYERS: LAYERS, DEFAULT_ACTIVITY: DEFAULT_ACTIVITY, DEFAULT_VIEW: DEFAULT_VIEW,
    ACT_KEY: ACT_KEY, normActivity: normActivity, normView: normView, readState: readState, writeSearch: writeSearch, layersFor: layersFor };

  // ---------------- browser only below ----------------
  api.boot = function () {
    if (typeof document === "undefined" || document.getElementById("stModes")) return;
    var state = { activity: DEFAULT_ACTIVITY, view: DEFAULT_VIEW }, pending = {}, bar, sel, actBtns = [], viewBtns = [];
    function lsGet() { try { return localStorage.getItem(ACT_KEY); } catch (e) { return null; } }
    function lsSet(v) { try { localStorage.setItem(ACT_KEY, v); } catch (e) { /* private mode */ } }
    function emit(name, detail) { try { window.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* old browser */ } }
    function keyOf(el) { return el.id || el.getAttribute("data-layer") || el.getAttribute("data-place") || ""; }

    // Flip the Layers panel's switches; one whose add-on row has not mounted yet stays pending until it does.
    function flushPending() {
      var panel = document.getElementById("layers");
      if (!panel) return;
      panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
        var k = keyOf(c);
        if (!Object.prototype.hasOwnProperty.call(pending, k)) return;
        var want = pending[k];
        delete pending[k];
        if (c.checked !== want) { c.checked = want; c.dispatchEvent(new Event("change", { bubbles: true })); }
      });
    }
    function applyLayers(activity) {
      pending = layersFor(activity);
      flushPending();
    }

    var queued = false, restoring = false, clock = window.SalishTime;
    function runsBtn() { return document.getElementById("runsBtn"); }
    function runsOpen() { var b = runsBtn(); return !!(b && b.getAttribute("aria-expanded") === "true"); }
    function syncRuns(saved) {
      var want = state.view === "seasons" && !(saved && saved.closed && clock && !clock.live()), r = window.SalishRuns;
      if (r && want !== runsOpen()) { if (want) r.open(); else r.close(); }
      queued = want && !runsOpen();
    }
    document.addEventListener("salishruns:ready", function () { if (queued) syncRuns(); });
    function reflect() {
      if (restoring) return;
      var v = runsOpen() || (clock && !clock.live()) ? "seasons" : "live";
      if (v !== state.view) setView(v, "sync");
      else if (v === "seasons") remember();
    }
    function watchRuns() {
      var b = runsBtn();
      window.addEventListener("salish:time", reflect);
      if (b && window.MutationObserver) new MutationObserver(reflect).observe(b, { attributes: true, attributeFilter: ["aria-expanded"] });
    }

    function paint() {
      actBtns.forEach(function (b) { setChecked(b, b.getAttribute("data-activity") === state.activity); });
      viewBtns.forEach(function (b) { setChecked(b, b.getAttribute("data-view") === state.view); });
      if (sel) sel.value = state.activity;
      document.documentElement.setAttribute("data-st-activity", state.activity);
      document.documentElement.setAttribute("data-st-view", state.view);
    }
    function setChecked(b, on) { b.setAttribute("aria-checked", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; }
    // Scrubbing and closing Runs update this entry, never the shared URL.
    function snapshot() {
      return { activity: state.activity, view: state.view, at: clock && !clock.live() ? clock.now() : null, closed: !runsOpen() && !queued };
    }
    function remember() {
      var s = snapshot(), old = history.state && history.state.stModes;
      if (old && old.activity === s.activity && old.view === s.view && old.at === s.at && old.closed === s.closed) return;
      try { history.replaceState(Object.assign({}, history.state, { stModes: s }), ""); } catch (e) { /* private mode */ }
    }
    function pushUrl() {
      var s = writeSearch(location.search, state);
      if (s !== location.search) history.pushState({ stModes: snapshot() }, "", location.pathname + s + location.hash);
    }
    function setActivity(a, how) {
      a = normActivity(a);
      if (!a) return;
      var changed = a !== state.activity;
      state.activity = a;
      lsSet(a);
      paint();
      if (how !== "pop") pushUrl();
      applyLayers(a);
      if (changed || how !== "pop") emit("salish:activity", { activity: a, layers: layersFor(a) });
    }
    function setView(v, how, saved) {
      v = normView(v);
      if (!v) return;
      state.view = v;
      if (how !== "sync") {
        restoring = true;
        if (clock && v === "live") clock.set(null);
        else if (clock && saved) clock.set(Number.isFinite(saved.at) ? saved.at : null);
        restoring = false;
        syncRuns(saved);
      }
      paint();
      if (how !== "pop") pushUrl();
      emit("salish:view", { view: v });
    }

    function group(label, cls, items, attr, onPick) {
      var g = document.createElement("div");
      g.className = "stm-grp " + cls;
      g.setAttribute("role", "radiogroup");
      g.setAttribute("aria-label", label);
      var btns = items.map(function (it) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "stm-pill";
        b.setAttribute("role", "radio");
        b.setAttribute(attr, it.id);
        // Narrow screens: the short word on the chosen view, the glyph alone on the other; the name stays the full label.
        b.innerHTML = (it.glyph ? '<span class="stm-glyph" aria-hidden="true">' + it.glyph + "</span>" : "") + '<span class="stm-l"></span>' +
          (it.short ? '<span class="stm-s" aria-hidden="true"></span>' : "");
        b.querySelector(".stm-l").textContent = it.label;
        if (it.short) { b.querySelector(".stm-s").textContent = it.short; b.setAttribute("aria-label", it.label); }
        b.addEventListener("click", function () { onPick(it.id); });
        g.appendChild(b);
        return b;
      });
      g.addEventListener("keydown", function (e) {
        var i = btns.indexOf(document.activeElement), n = btns.length, j = -1;
        if (i < 0) return;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % n;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + n) % n;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = n - 1;
        if (j < 0) return;
        e.preventDefault();
        btns[j].focus();
        btns[j].click(); // radio pattern: arrows move the choice with the focus
      });
      return { el: g, btns: btns };
    }

    // The wind pill is weather.js's own #wxStrip, made here inside the strip (it fills it and opens its panel as before).
    function helpDot() {
      var d = bar && bar.querySelector(".stm-help-dot");
      if (d) d.hidden = !document.getElementById("welcomePill"); // the pill exists until the tour is seen
    }
    function adoptPanel() {
      var p = bar && bar.querySelector("#wxPanel"); // weather.js mounts its panel after the strip
      if (p) document.body.appendChild(p);
    }

    function build() {
      bar = document.createElement("div");
      bar.id = "stModes";
      bar.className = "stm-bar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "What are you doing? Map mode");
      var a = group("What are you doing?", "stm-acts", ACTIVITIES, "data-activity", function (id) { setActivity(id, "pick"); });
      var v = group("Map view", "stm-views", VIEWS, "data-view", function (id) { setView(id, "pick"); });
      actBtns = a.btns; viewBtns = v.btns;
      sel = document.createElement("select");
      sel.className = "stm-sel";
      sel.setAttribute("aria-label", "What are you doing?");
      ACTIVITIES.forEach(function (it) { var o = document.createElement("option"); o.value = it.id; o.textContent = it.label; sel.appendChild(o); });
      sel.addEventListener("change", function () { setActivity(sel.value, "pick"); });
      bar.appendChild(sel);
      bar.appendChild(a.el);
      var sep = document.createElement("span"); sep.className = "stm-sep"; sep.setAttribute("aria-hidden", "true");
      bar.appendChild(sep);
      bar.appendChild(v.el);
      var help = document.createElement("button");
      help.type = "button";
      help.className = "stm-help";
      help.setAttribute("aria-label", "Help: New here? 6 things");
      help.title = "New here? 6 things";
      help.innerHTML = '<span class="stm-help-q" aria-hidden="true">?</span><b class="stm-help-dot" hidden></b>';
      help.addEventListener("click", function () { if (window.SalishWelcome) window.SalishWelcome.open(); });
      bar.appendChild(help);
      var ws = document.getElementById("wxStrip");
      if (!ws) {
        ws = document.createElement("button");
        ws.id = "wxStrip"; ws.className = "wxstrip"; ws.type = "button";
        ws.setAttribute("aria-expanded", "false"); ws.setAttribute("aria-controls", "wxPanel"); ws.setAttribute("aria-label", "Loading forecast");
        ws.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
      }
      var slot = document.createElement("div"); slot.className = "stm-wx"; slot.appendChild(ws); bar.appendChild(slot);
      var head = document.querySelector("header.stnav");
      if (head && head.nextSibling) head.parentNode.insertBefore(bar, head.nextSibling); else document.body.appendChild(bar);
      paint();
      watchRuns();
      if (window.MutationObserver) {
        new MutationObserver(adoptPanel).observe(bar, { childList: true, subtree: true });
        new MutationObserver(helpDot).observe(document.body, { childList: true }); // the welcome pill mounts late
      }
      var panel = document.getElementById("layers");
      if (panel && window.MutationObserver) new MutationObserver(function () { if (Object.keys(pending).length) flushPending(); }).observe(panel, { childList: true, subtree: true });
    }
    function start() {
      var s = readState(location.search, lsGet());
      var revisit = history.state && history.state.stModes;
      state.activity = s.activity; state.view = s.view;
      build();
      setView(s.view, "pop", revisit);
      remember();
      // A followed link (?activity= or Home's ?mode=) sets the layers; a plain visit keeps the angler's saved switches.
      if (s.fromUrl && !revisit) {
        lsSet(s.activity);
        if (document.readyState === "complete") applyLayers(s.activity);
        else window.addEventListener("load", function () { applyLayers(s.activity); }); // after app.js restores saved switches
      }
    }
    window.addEventListener("popstate", function (e) {
      var s = (e.state && e.state.stModes) || readState(location.search, lsGet());
      if (s.activity !== state.activity) setActivity(s.activity, "pop");
      setView(s.view, "pop", s);
    });
    api.get = function () { return { activity: state.activity, view: state.view }; };
    api.setActivity = function (a) { setActivity(a, "pick"); };
    api.setView = function (v) { setView(v, "pick"); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  };
  return api;
});
