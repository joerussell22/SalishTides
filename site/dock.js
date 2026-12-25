// SalishTides Right Inspector (master design §4.4). On the desktop map (900 px and up) one dock frames the right
// panels: Recon brief (#card) and Layers (#layers). The panels keep their own DOM, content and close buttons (app.js);
// dock.js draws the tab strip, follows whichever panel is open so the strip says which one is up, and owns the dock's
// width: drag its left edge, use the keys on the handle, or press Reset Dock. One localStorage key, st_rdock_v1, holds
// the width and whether the dock was open; a missing or bad value falls back to the default dock. Phones keep app.css's sheets.
(function () {
  "use strict";
  var KEY = "st_rdock_v1", LAYERS_KEY = "st_layers_v2"; // app.js reads the second at boot and opens Layers unless it is "0"
  var PANES = { recon: "card", layers: "layers" }, TAB = { card: "recon", layers: "layers" }, ORDER = ["recon", "layers"];
  var W_MIN = 320, W_MAX = 560, VW = 0.45; // master design §4.4: 320–560 px wide, and never more than 45vw so the map keeps the larger share
  var dock = document.getElementById("rdock"), host = window.SalishDockHost, body = document.body, root = document.documentElement;
  var tabs = dock.querySelectorAll(".rdock-tab"), resetBtn = document.getElementById("rdockReset"), grip = dock.querySelector(".rdock-h");
  var active = null, st = { w: 0 }, drag = null, hideTimer = 0, saveTimer = 0;
  function desk() { return window.innerWidth >= 900; }
  function el(tab) { return document.getElementById(PANES[tab]); }
  function shown(tab) { var e = el(tab); return !!(e && !e.hidden); }
  function defW() { return Math.round(Math.max(360, Math.min(480, window.innerWidth * 0.24))); } // the width the panels opened at before the dock (app.js defaultCardW)
  function maxW() { return Math.min(W_MAX, Math.floor(window.innerWidth * VW)); }

  function load() { // a missing or bad value falls back to the default dock
    var o = null;
    try { o = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { o = null; }
    return { w: o && typeof o.w === "number" && isFinite(o.w) ? Math.round(Math.max(W_MIN, Math.min(maxW(), o.w))) : defW(), open: !o || o.open !== 0 };
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!desk() || !st.w) return;
      var open = active ? 1 : 0;
      try { localStorage.setItem(KEY, JSON.stringify({ v: 1, w: st.w, open: open })); localStorage.setItem(LAYERS_KEY, open ? "1" : "0"); } catch (e) { /* private mode */ }
    }, 150);
  }
  function size(w) {
    st.w = Math.round(Math.max(W_MIN, Math.min(maxW(), w)));
    root.style.setProperty("--rdock-w", st.w + "px");
    dock.classList.toggle("rdock-tight", st.w < 440); // below 440 px Reset Dock folds to its icon so the labels fit
    grip.setAttribute("aria-valuemax", String(maxW())); grip.setAttribute("aria-valuenow", String(st.w));
    if (host) host.resizing();
  }
  // The strip follows the panels: the panel un-hidden last is the open tab. Which panel is up stays app.js's job.
  function sync(recs) {
    if (!desk() || !st.w) return;
    var prev = active, cand = null, i, rec;
    for (i = 0; recs && i < recs.length; i++) { rec = recs[i]; if (!rec.target.hidden && rec.attributeName === "hidden" && rec.oldValue !== null) cand = TAB[rec.target.id] || cand; }
    if (cand) active = cand;
    else if (!shown(active)) { active = null; for (i = 0; i < ORDER.length && !active; i++) if (shown(ORDER[i])) active = ORDER[i]; } // the open panel went down: the other one takes the dock if it is up
    var follow = prev && prev !== active ? el(prev) : null; // focus that sat inside a panel which just went down moves to the selected tab
    for (i = 0; i < tabs.length; i++) {
      var b = tabs[i], on = b.getAttribute("data-pane") === active, off = b.getAttribute("data-pane") === "recon" && !(host && host.hasCard());
      b.setAttribute("aria-selected", String(on)); b.setAttribute("aria-disabled", String(off));
      b.tabIndex = off || (active && !on) ? -1 : 0;
      if (on && follow && follow.contains(document.activeElement)) b.focus({ preventScroll: true });
    }
    clearTimeout(hideTimer);
    if (active) {
      if (dock.hidden) requestAnimationFrame(function () { body.classList.add("rdock-on"); });
      dock.hidden = false;
      if (active === "recon" && host) host.syncMax(st.w >= maxW());
    } else hideTimer = setTimeout(function () { // nothing is up: the dock slides away, and focus that was inside follows the panel app.js would have returned it to
      body.classList.remove("rdock-on"); dock.hidden = true;
      var was = el(prev);
      if (was && was.contains(document.activeElement)) { var lb = document.getElementById("layersBtn"); if (lb) lb.focus({ preventScroll: true }); }
    }, 320);
    save();
  }
  function show(tab, user) {
    if (!desk() || !st.w || !tab || tab === active) return;
    if (tab === "recon") { if (host && host.hasCard()) host.reopenCard(); } // no spot picked yet: there is no brief to bring back
    else window.SalishLayers.setOpen(true, !!user); // a tab click also moves focus into Layers
  }
  function toggleMax() { // the card's expand / restore button now widens the whole dock
    var max = st.w < maxW();
    size(max ? maxW() : defW()); save();
    if (host) { host.syncMax(max); host.reframe(); }
  }

  // Resize: mouse, touch and pen drag the left edge. The keyboard steps 16 px (64 with Shift); Home / End go to the limits; Enter or 0 resets.
  grip.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, w: st.w };
    body.style.setProperty("--rdock-cur", getComputedStyle(grip).cursor);
    body.classList.add("rdock-drag");
    try { grip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  grip.addEventListener("pointermove", function (e) { if (drag && e.pointerId === drag.id) size(drag.w + drag.x - e.clientX); });
  function end(e) { // only a dock that got wider can have covered the open spot: ease it back into view
    if (!drag || e.pointerId !== drag.id) return;
    var wider = st.w > drag.w;
    drag = null; body.classList.remove("rdock-drag"); save();
    if (wider && host) host.reframe(true);
  }
  grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  grip.addEventListener("dblclick", function (e) { e.preventDefault(); size(defW()); save(); if (host) host.reframe(true); });
  grip.addEventListener("keydown", function (e) {
    var k = e.key, w;
    if (k === "ArrowLeft" || k === "ArrowRight") w = st.w + (k === "ArrowLeft" ? 16 : -16) * (e.shiftKey ? 4 : 1);
    else if (k === "Home" || k === "End") w = k === "Home" ? W_MIN : maxW();
    else if (k === "Enter" || k === "0") w = defW();
    else return;
    e.preventDefault(); size(w); save();
    if (host) host.reframe(true);
  });

  dock.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (b === resetBtn) { size(defW()); save(); if (host) { host.syncMax(false); host.reframe(); } }
    else if (b && b.hasAttribute("data-pane") && b.getAttribute("aria-disabled") !== "true") show(b.getAttribute("data-pane"), true);
  });
  dock.addEventListener("keydown", function (e) { // on the strip, the arrow keys walk the tabs and open each one
    var i = Array.prototype.indexOf.call(tabs, e.target);
    if (i < 0 || !/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) return;
    e.preventDefault();
    i = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    if (tabs[i].getAttribute("aria-disabled") === "true") return;
    tabs[i].focus(); show(tabs[i].getAttribute("data-pane"), true);
  });
  function boot() {
    if (!desk()) return;
    var s = load();
    size(s.w);
    sync();
    if (!s.open && shown("layers")) window.SalishLayers.setOpen(false, false); // the reader left the dock closed, but the two keys disagreed: app.js opened Layers
  }
  window.addEventListener("load", boot); // after app.js's own load boot, which opens Layers unless st_layers_v2 is "0"
  window.addEventListener("resize", function () {
    clearTimeout(hideTimer);
    if (!desk()) { active = null; body.classList.remove("rdock-on", "rdock-drag"); dock.hidden = true; return; } // phones keep the bottom sheets from app.css
    if (!st.w) { boot(); return; }
    if (st.w > maxW()) size(maxW());
    sync();
  });
  var mo = new MutationObserver(function (recs) { sync(recs); });
  ORDER.forEach(function (tab) { var e = el(tab); if (e) mo.observe(e, { attributes: true, attributeOldValue: true, attributeFilter: ["hidden"] }); });
  window.SalishDock = { width: function () { return desk() ? st.w : 0; }, toggleMax: toggleMax };
})();
