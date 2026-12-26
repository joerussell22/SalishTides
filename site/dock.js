// SalishTides Right Docked Inspector (Master Design §4.4). On the desktop map (900 px and up) one dock
// frames the three right panels: Recon brief (#card), Run calendar (#runs) and Layers (#layers).
// The panels keep their own DOM, content and close buttons (app.js, runs.js). dock.js shows one at a
// time and follows whichever one opens, so nothing stacks on the right edge. It owns the dock's size
// (drag the left edge, the bottom edge or the corner), the Reset Dock button, and one localStorage
// key, st_rdock_v1 (size, tab and open state). A missing or bad value falls back to the default dock.
// A panel closed by its own control brings back the panel it displaced, because on main the two stayed
// open together. Phones keep the three bottom sheets exactly as before.
(function () {
  "use strict";
  var KEY = "st_rdock_v1", LAYERS_KEY = "st_layers_v2"; // app.js reads the second at boot. It is kept in step so the saved tab opens without Layers showing first.
  var PANES = { recon: "card", runs: "runs", layers: "layers" }, TAB = { card: "recon", runs: "runs", layers: "layers" }, ORDER = ["recon", "runs", "layers"];
  var W_MIN = 320, W_MAX = 560, VW = 0.45, H_MIN = 40, H_MAX = 88, DEF_H = 72; // Master Design §4.4: 320–560 px wide and at most 45vw; 40–88vh tall
  var dock = document.getElementById("rdock"), host = window.SalishDockHost, body = document.body, root = document.documentElement;
  var tabs = dock.querySelectorAll(".rdock-tab"), resetBtn = document.getElementById("rdockReset");
  var grips = { w: dock.querySelector(".rdock-h"), h: dock.querySelector(".rdock-v"), c: dock.querySelector(".rdock-c") };
  var active = null, lastTab = "layers", st = { w: 0, h: DEF_H }, maxFrom = 0, drag = null, hideTimer = 0, saveTimer = 0;
  var stack = [], userClose = null, focusWhen = null; // stack, last first: each panel the Run calendar took the dock from, or that took it from the calendar
  function desk() { return window.innerWidth >= 900; }
  function el(tab) { return document.getElementById(PANES[tab]); }
  // shown = counts as the open tab. closing = sliding out on its way to hidden.
  function shown(tab) { var e = el(tab); return !!(e && !e.hidden && (tab !== "runs" || e.classList.contains("open"))); }
  function closing(tab) { var e = el(tab); return !e || e.hidden || (tab !== "layers" && !e.classList.contains("open")); }
  function defW() { return Math.round(Math.max(360, Math.min(480, window.innerWidth * 0.24))); } // the width the Recon card opened at before the dock (app.js defaultCardW)
  function maxW() { return Math.min(W_MAX, Math.floor(window.innerWidth * VW)); }
  function dockVh() { return Math.round(dock.getBoundingClientRect().height / window.innerHeight * 100); }

  function load() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { o = null; }
    var num = function (v) { return !!o && typeof v === "number" && isFinite(v); }; // any missing or bad value falls back to the default dock
    return {
      w: num(o && o.w) ? Math.round(Math.max(W_MIN, Math.min(maxW(), o.w))) : defW(),
      h: num(o && o.h) ? Math.round(Math.max(H_MIN, Math.min(H_MAX, o.h)) * 10) / 10 : DEF_H,
      tab: o && PANES[o.tab] ? o.tab : "layers",
      open: o && o.open === 0 ? 0 : o && o.open === 1 ? 1 : null
    };
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!desk() || !st.w) return;
      var o = { v: 1, w: st.w, h: st.h, tab: active || lastTab, open: active ? 1 : 0 };
      try { localStorage.setItem(KEY, JSON.stringify(o)); localStorage.setItem(LAYERS_KEY, o.open && o.tab === "layers" ? "1" : "0"); } catch (e) { /* private mode */ }
    }, 150);
  }
  function size(w, h) {
    if (w != null) st.w = Math.round(Math.max(W_MIN, Math.min(maxW(), w)));
    if (h != null) st.h = Math.round(Math.max(H_MIN, Math.min(H_MAX, h)) * 10) / 10;
    root.style.setProperty("--rdock-w", st.w + "px");
    root.style.setProperty("--rdock-h", st.h + "vh");
    dock.classList.toggle("rdock-tight", st.w < 440); // below 440 px Reset Dock folds to its icon so the three labels fit
    var vh = String(dockVh());
    grips.w.setAttribute("aria-valuemax", String(maxW())); grips.w.setAttribute("aria-valuenow", String(st.w));
    grips.h.setAttribute("aria-valuenow", vh); grips.h.setAttribute("aria-valuetext", vh + "% of window height");
    grips.c.setAttribute("aria-valuemax", String(maxW())); grips.c.setAttribute("aria-valuenow", String(st.w));
    if (host) host.resizing();
  }
  // The tab strip follows the panels: whichever panel opened last takes the dock, and the other two go back down.
  var pending = null; // a panel that started opening but has not finished sliding in (Runs takes two frames)
  function sync(recs) {
    if (!desk() || !st.w) return;
    var was = active, cand = null, i, t;
    for (i = 0; recs && i < recs.length; i++) { // a panel "opens" when it is un-hidden, or when Runs first gains .open (runs.js builds it already un-hidden)
      var rec = recs[i];
      t = TAB[rec.target.id];
      if (t && !rec.target.hidden && ((rec.attributeName === "hidden" && rec.oldValue !== null) || (rec.attributeName === "class" && rec.target.classList.contains("open") && String(rec.oldValue || "").split(/\s+/).indexOf("open") < 0))) cand = t;
    }
    if (cand) pending = cand;
    if (pending && (!el(pending) || el(pending).hidden)) pending = null; // closed again before it opened
    if (pending && shown(pending)) { active = pending; pending = null; }
    else {
      var rival = null;
      for (i = 0; i < ORDER.length && !rival; i++) if (ORDER[i] !== active && shown(ORDER[i]) && !closing(ORDER[i])) rival = ORDER[i];
      if (!shown(active) || (closing(active) && rival)) { // the open panel is gone, or it is on its way down and another one is up
        active = rival;
        for (i = 0; i < ORDER.length && !active; i++) if (shown(ORDER[i])) active = ORDER[i];
      }
    }
    if (active) lastTab = active;
    if (was && active && active !== was && (was === "runs" || active === "runs")) stack.push(was); // on main the calendar and the panel it covered stayed open together, so each stays beneath the other
    for (i = 0; i < ORDER.length; i++) { // one panel at a time: anything else still up goes back down
      t = ORDER[i];
      if (t === active || closing(t)) continue;
      if (t === "layers") window.SalishLayers.setOpen(false, false);
      else if (t === "runs") window.SalishRuns.close();
      else if (host) host.closeCard();
    }
    for (i = 0; i < tabs.length; i++) {
      var b = tabs[i], on = b.getAttribute("data-pane") === active, off = b.getAttribute("data-pane") === "recon" && !(host && host.hasCard());
      b.setAttribute("aria-selected", String(on)); b.setAttribute("aria-disabled", String(off));
      b.tabIndex = off || (active && !on) ? -1 : 0;
    }
    clearTimeout(hideTimer);
    if (active) {
      if (dock.hidden) requestAnimationFrame(function () { body.classList.add("rdock-on"); });
      dock.hidden = false;
      if (active === "recon" && host) host.syncMax(st.w >= maxW());
    } else if (userClose && stack.length) { show(stack.pop()); return; } // closed by its own control: the panel beneath it comes back
    else {
      stack.length = 0; focusWhen = null;
      hideTimer = setTimeout(function () { // focus does not drop to the page when the dock goes
        var inside = dock.contains(document.activeElement), nb = document.getElementById(lastTab === "runs" ? "runsBtn" : "layersBtn");
        body.classList.remove("rdock-on"); dock.hidden = true;
        if (inside && nb) nb.focus({ preventScroll: true });
      }, 320);
    }
    if (userClose && (userClose !== active || (shown(userClose) && !closing(userClose)))) userClose = null; // the closed panel is gone, or the close never happened
    if (focusWhen && focusWhen === active) { focusWhen = null; focusTab(); }
    save();
  }
  function focusTab() { var b = dock.querySelector('.rdock-tab[aria-selected="true"]'); if (b) b.focus({ preventScroll: true }); }
  function show(tab, user) {
    if (!desk() || !st.w || !tab || (tab === active && shown(tab))) return;
    if (tab === "recon" && !(host && host.hasCard())) tab = "layers"; // no spot picked yet: the dock opens on Layers
    pending = tab; // the requested tab wins this sync(), or the loop in it puts Layers straight back down while Runs is still up
    if (user) focusWhen = tab; // opened from the strip: focus stays on the strip instead of jumping into the panel
    if (tab === "recon") host.reopenCard();
    else if (tab === "runs") openRuns(40);
    else window.SalishLayers.setOpen(true, false);
    sync();
  }
  function openRuns(tries) { // runs.js loads after the first map frame: wait for the file, then for its data
    if (!window.SalishRuns) { if (tries > 0) setTimeout(function () { openRuns(tries - 1); }, 250); return; }
    window.SalishRuns.ready.then(function (d) {
      if (d) { window.SalishRuns.open(); sync(); } else { focusWhen = null; document.getElementById("runsBtn").click(); } // no data: the button retries
    });
  }
  function toggleMax() { // the card's expand / restore button, now for the whole dock
    if (st.w >= maxW()) size(maxFrom || defW(), null); else { maxFrom = st.w; size(maxW(), null); }
    save();
    if (host) { host.syncMax(st.w >= maxW()); host.reframe(true); }
  }
  // Two-axis resize. Mouse, touch and pen drag; keyboard steps 16 px or 2vh (4x with Shift); Home / End go to the limits; Enter or 0 resets.
  function grip(g, axes) {
    g.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, w: st.w, h: dock.getBoundingClientRect().height };
      body.style.setProperty("--rdock-cur", getComputedStyle(g).cursor);
      body.classList.add("rdock-drag");
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    g.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (axes.w) size(drag.w + drag.x - e.clientX, null);
      if (axes.h) size(null, (drag.h + e.clientY - drag.y) / window.innerHeight * 100);
    });
    var end = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var wChanged = drag.w !== st.w;
      drag = null; body.classList.remove("rdock-drag"); save();
      if (host) host.reframe(wChanged); // only a dock that changed width can have covered the open spot
    };
    g.addEventListener("pointerup", end);
    g.addEventListener("pointercancel", end);
    g.addEventListener("dblclick", function (e) { e.preventDefault(); size(axes.w ? defW() : null, axes.h ? DEF_H : null); save(); });
    g.addEventListener("keydown", function (e) {
      var k = e.key, m = e.shiftKey ? 4 : 1, w = null, h = null;
      if (axes.w && (k === "ArrowLeft" || k === "ArrowRight")) w = st.w + (k === "ArrowLeft" ? 16 : -16) * m;
      else if (axes.h && (k === "ArrowUp" || k === "ArrowDown")) h = st.h + (k === "ArrowDown" ? 2 : -2) * m;
      else if (k === "Home" || k === "End") { w = axes.w ? (k === "Home" ? W_MIN : maxW()) : null; h = axes.h ? (k === "Home" ? H_MIN : H_MAX) : null; }
      else if (k === "Enter" || k === "0") { w = axes.w ? defW() : null; h = axes.h ? DEF_H : null; }
      else return;
      e.preventDefault(); size(w, h); save();
      if (host) host.reframe(w != null);
    });
  }
  grip(grips.w, { w: 1 }); grip(grips.h, { h: 1 }); grip(grips.c, { w: 1, h: 1 });

  dock.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b === resetBtn) { size(defW(), DEF_H); save(); if (host) { host.syncMax(false); host.reframe(true); } return; }
    if (b.hasAttribute("data-pane") && b.getAttribute("aria-disabled") !== "true") show(b.getAttribute("data-pane"), true);
  });
  dock.addEventListener("keydown", function (e) { // on the tab strip, arrows walk the tabs and open each one
    var i = Array.prototype.indexOf.call(tabs, e.target);
    if (i < 0 || !/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) return;
    e.preventDefault();
    i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    if (tabs[i].getAttribute("aria-disabled") === "true") return;
    tabs[i].focus(); show(tabs[i].getAttribute("data-pane"), true);
  });
  // Only a panel's own control brings anything back: its close button, Escape, or its nav button while it is open. The 60% map rule in
  // app.js, the weather panel and the swaps above close panels without one, so the dock never reopens a panel over a drawer the reader opened.
  var CLOSES = "#card .card-ctrls .x,#layersClose,#runs .rc-close,#runsBtn[aria-expanded=true],#layersBtn[aria-expanded=true]";
  document.addEventListener("click", function (e) { userClose = e.target.closest && e.target.closest(CLOSES) ? active : null; }, true);
  document.addEventListener("keydown", function (e) { userClose = e.key === "Escape" ? active : null; }, true);
  function boot() {
    if (!desk()) return;
    var s = load();
    size(s.w, s.h);
    sync();
    if (s.open === 1) {
      if (s.tab !== "layers" && shown("layers")) window.SalishLayers.setOpen(false, false); // same task as app.js's boot, so Layers never flashes before the saved tab
      show(s.tab); // no saved state (first visit, or a bad one): whatever app.js opened at boot is the default dock
    } else if (s.open === 0 && shown("layers")) window.SalishLayers.setOpen(false, false);
    sync();
  }
  window.addEventListener("load", boot); // runs after app.js's own load boot, which opens Layers unless st_layers_v2 is "0"
  window.addEventListener("resize", function () {
    clearTimeout(hideTimer);
    if (!desk()) { active = null; stack.length = 0; focusWhen = null; body.classList.remove("rdock-on", "rdock-drag"); dock.hidden = true; return; } // phones keep the bottom sheets from app.css
    if (!st.w) { boot(); return; }
    if (st.w > maxW()) size(maxW(), null); else size(null, null);
    sync();
  });
  var mo = new MutationObserver(function (recs) { sync(recs); });
  function watch(e) { if (e) mo.observe(e, { attributes: true, attributeOldValue: true, attributeFilter: ["hidden", "class"] }); }
  watch(el("layers")); watch(el("recon"));
  new MutationObserver(function () { watch(el("runs")); sync(); }).observe(body, { childList: true }); // runs.js builds #runs the first time it opens
  window.SalishDock = { width: function () { return desk() ? st.w : 0; }, toggleMax: toggleMax };
})();
