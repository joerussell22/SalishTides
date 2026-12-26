// MAP-1a (issue #207, spec docs/specs/MAP-1.md Section A (a)): the "What are you doing?" command bar on /map.
// Left: five activity pills (Shore · Boat · Rivers & Lakes · Crab · Clam). Right: ● Live Now | ◈ Species & Seasons.
// State lives in ?activity=&view= and localStorage.st_activity; back/forward and deep links restore it.
// Choosing an activity flips the Layers panel's own switches (the same inputs, the same "change" events app.js
// and the add-ons already listen to), so this file owns no layer logic and every layer stays switchable by hand.
// Planning only, not navigation.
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
    { id: "live", label: "Live Now", glyph: "●" },
    { id: "seasons", label: "Species & Seasons", glyph: "◈" }
  ];
  var DEFAULT_ACTIVITY = "boat", DEFAULT_VIEW = "live";
  // Home's planner writes ?mode= (shore | pier | boat | clam-beach); other spellings people type are accepted too.
  var ALIASES = { pier: "shore", "clam-beach": "clam", clams: "clam", shellfish: "clam", oyster: "clam", "rivers-lakes": "rivers",
    river: "rivers", lakes: "rivers", lake: "rivers", freshwater: "rivers", crabbing: "crab" };

  // Activity -> Layers-panel switches. Keys are the Layers panel's own keys (app.js layerKeyOf: the input's id,
  // else data-layer, else data-place). true = switch on, false = switch off. A layer not named here (roads, wind,
  // soundings, depth bands, nautical chart, border, my waypoints, running now, satellite) is never touched:
  // those stay the angler's own choice. Every key is checked against the site by scripts/test_map_1a.mjs.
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
  // Pure: the state a page address (and the remembered activity) asks for. ?activity= wins, then Home's ?mode=,
  // then localStorage, then Boat. ?view= is live unless it says seasons.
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
    var state = { activity: DEFAULT_ACTIVITY, view: DEFAULT_VIEW }, pending = {}, bar, actBtns = [], viewBtns = [];
    function lsGet() { try { return localStorage.getItem(ACT_KEY); } catch (e) { return null; } }
    function lsSet(v) { try { localStorage.setItem(ACT_KEY, v); } catch (e) { /* private mode */ } }
    function emit(name, detail) { try { window.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* old browser */ } }
    function keyOf(el) { return el.id || el.getAttribute("data-layer") || el.getAttribute("data-place") || ""; }

    // Flip the Layers panel's switches. Add-ons mount their rows after first paint, so a switch that is not
    // there yet stays pending and is set the moment its row appears (after the panel's own restore runs).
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

    // Species & Seasons: the site's real seasonal view today is the Run calendar (runs.js, #runs, opened by #runsBtn).
    // The switch mirrors it both ways: Seasons opens it, Live Now closes it, and opening or closing it any other way
    // (Runs button, its ×, Esc) moves the switch. SS-1's Species -> Season -> Runs left panel is not built yet;
    // nothing is invented here.
    var runsReady = false;
    function runsBtn() { return document.getElementById("runsBtn"); }
    function runsOpen() { var b = runsBtn(); return !!(b && b.getAttribute("aria-expanded") === "true"); }
    function syncRuns() {
      var b = runsBtn();
      if (b && runsReady && (state.view === "seasons") !== runsOpen()) b.click();
    }
    document.addEventListener("salishruns:ready", function () { runsReady = true; syncRuns(); });
    function watchRuns() {
      var b = runsBtn();
      if (!b || !window.MutationObserver) return;
      new MutationObserver(function () {
        if (!runsReady) return;
        var want = runsOpen() ? "seasons" : "live";
        if (want !== state.view) setView(want, "runs");
      }).observe(b, { attributes: true, attributeFilter: ["aria-expanded"] });
    }

    function paint() {
      actBtns.forEach(function (b) { setChecked(b, b.getAttribute("data-activity") === state.activity); });
      viewBtns.forEach(function (b) { setChecked(b, b.getAttribute("data-view") === state.view); });
      document.documentElement.setAttribute("data-st-activity", state.activity);
      document.documentElement.setAttribute("data-st-view", state.view);
    }
    function setChecked(b, on) { b.setAttribute("aria-checked", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; }
    function pushUrl() {
      var s = writeSearch(location.search, state);
      if (s !== location.search) history.pushState({ stModes: { activity: state.activity, view: state.view } }, "", location.pathname + s + location.hash);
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
    function setView(v, how) {
      v = normView(v);
      if (!v) return;
      state.view = v;
      paint();
      if (how !== "pop") pushUrl();
      syncRuns();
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
        b.innerHTML = (it.glyph ? '<span class="stm-glyph" aria-hidden="true">' + it.glyph + "</span>" : "") + "<span></span>";
        b.lastChild.textContent = it.label;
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

    // The bar shares the row under the top bar with the weather strip and the welcome pill when it fits between them;
    // otherwise it takes its own row and the floating chrome below it moves down by the bar's height (--wx-top).
    function layout() {
      if (!bar) return;
      var html = document.documentElement, was = html.classList.contains("st-modes-stack");
      html.style.setProperty("--st-modes-h", bar.offsetHeight + "px");
      var stack = window.innerWidth <= 640;
      if (!stack) {
        var r = bar.getBoundingClientRect();
        ["wxStrip", "welcomePill"].forEach(function (id) {
          var el = document.getElementById(id);
          if (!el) return;
          if (!el._stmWatch && window.ResizeObserver) { el._stmWatch = 1; new ResizeObserver(layout).observe(el); } // the strip widens when alerts load
          if (el.hidden) return;
          var o = el.getBoundingClientRect();
          if (o.width && o.right > r.left - 8 && o.left < r.right + 8) stack = true;
        });
      }
      if (stack !== was) {
        html.classList.toggle("st-modes-stack", stack);
        // app.js re-measures the weather strip (and --below-wx under it) on resize.
        requestAnimationFrame(function () { window.dispatchEvent(new Event("resize")); });
      }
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
      bar.appendChild(a.el);
      var sep = document.createElement("span"); sep.className = "stm-sep"; sep.setAttribute("aria-hidden", "true");
      bar.appendChild(sep);
      bar.appendChild(v.el);
      var head = document.querySelector("header.stnav");
      if (head && head.nextSibling) head.parentNode.insertBefore(bar, head.nextSibling); else document.body.appendChild(bar);
      paint();
      layout();
      watchRuns();
      if (window.ResizeObserver) new ResizeObserver(layout).observe(bar);
      window.addEventListener("resize", layout);
      window.addEventListener("salish:ready", layout);
      setTimeout(layout, 800);
      var panel = document.getElementById("layers");
      if (panel && window.MutationObserver) new MutationObserver(function () { if (Object.keys(pending).length) flushPending(); }).observe(panel, { childList: true, subtree: true });
      if (window.MutationObserver) new MutationObserver(layout).observe(document.body, { childList: true }); // the welcome pill mounts late
    }

    function start() {
      var s = readState(location.search, lsGet());
      // A reload (or Back into this page) keeps its history entry; then the saved switches, hand changes included, win.
      var revisit = !!(history.state && history.state.stModes);
      state.activity = s.activity; state.view = s.view;
      try { history.replaceState({ stModes: { activity: state.activity, view: state.view } }, ""); } catch (e) { /* sandboxed */ }
      build();
      emit("salish:view", { view: state.view });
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
      if (s.view !== state.view) setView(s.view, "pop");
    });
    api.get = function () { return { activity: state.activity, view: state.view }; };
    api.setActivity = function (a) { setActivity(a, "pick"); };
    api.setView = function (v) { setView(v, "pick"); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  };
  return api;
});
