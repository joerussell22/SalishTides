// SalishTides Left Panel controller (AO-028 Lane Z2: #135, #136, #138).
// Isolated module to avoid collisions with Z1c on site/app.js:
//  - #135: 1-click minimize button, Esc & click-outside dismiss with focus return to #hotToggle.
//  - #136: Single master Location Lock (explicit Current + Tide pairing) + unified Slack now / Next slack strip.
//  - #138: 1-tap species-to-contour highlight synced via st_layers_v2 + general cited depth + live WDFW "Check what's open" link (no hardcoded depth rule).
(function () {
  "use strict";
  var LAYERS_KEY = "st_layers_v2", HOUR = 3600000;
  var WDFW_RULES = "https://wdfw.wa.gov/fishing/regulations";
  var WDFW_EMERG = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var sheet = document.getElementById("sheet"), hotToggle = document.getElementById("hotToggle");
  var minBtn = document.getElementById("hotMinBtn"), lockEl = document.getElementById("lpLocationLock");
  var slackEl = document.getElementById("lpSlackStrip"), spEl = document.getElementById("lpSpeciesBridge");
  var spCache = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : WDFW_RULES; }
  function isDeskOpen() { return !!(sheet && window.innerWidth >= 900 && sheet.classList.contains("desk-open")); }
  function clock(ms) { return window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) : new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }); }

  // ---- #135: Minimize button + Esc + click-outside on map canvas (returns focus to #hotToggle) ----
  function dismiss(restoreFocus) {
    if (!isDeskOpen()) return;
    if (window.SalishSheet && typeof window.SalishSheet.set === "function") window.SalishSheet.set(false);
    if (restoreFocus && hotToggle) hotToggle.focus({ preventScroll: true });
  }
  if (minBtn) minBtn.addEventListener("click", function () { dismiss(true); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isDeskOpen()) { e.preventDefault(); dismiss(true); }
  });
  document.addEventListener("click", function (e) {
    if (!isDeskOpen()) return;
    var t = e.target;
    if (!t || (sheet && sheet.contains(t))) return;
    if (t.closest && (t.closest("#map .maplibregl-canvas") || t.id === "map")) dismiss(false);
  });

  // ---- Shared st_layers_v2 sync for Target fish depth contour highlight (#136 §4.3 / #138) ----
  function readLayersStore() {
    try { var v = JSON.parse(localStorage.getItem(LAYERS_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
  }
  function syncTargetDepth(on) {
    var box = document.querySelector('#layers input[data-layer="bands"]');
    if (box && box.checked !== !!on) { box.checked = !!on; box.dispatchEvent(new Event("change", { bubbles: true })); }
    else if (window.SalishDepth) window.SalishDepth.setVisible(!!on);
    try { var s = readLayersStore(); s.targetDepth = !!on; localStorage.setItem(LAYERS_KEY, JSON.stringify(s)); } catch (e) {}
  }

  // ---- #136: Single master Location Lock + unified Slack now / Next slack strip ----
  function paintLocationAndSlack() {
    var home = window.SalishHome, pred = window.SalishPredictions;
    var tideLab = document.getElementById("tideLab");
    var tideName = tideLab ? (tideLab.textContent || "").replace(/^Tide\s*·\s*/i, "").trim() : "";
    if (lockEl) {
      if (home && home.name && tideName && home.name.toLowerCase() !== tideName.toLowerCase()) {
        lockEl.innerHTML = '<b>Location lock</b> · Using ' + esc(home.name) + ' current + ' + esc(tideName) + ' tide';
        lockEl.hidden = false;
      } else if (home && home.name) {
        lockEl.innerHTML = '<b>Location lock</b> · ' + esc(home.name) + ' current &amp; tide';
        lockEl.hidden = false;
      } else { lockEl.hidden = true; }
    }
    if (!slackEl) return;
    var st = pred && home && home.id && pred.currents ? pred.currents[home.id] : null;
    if (!st || !Array.isArray(st.events) || !st.events.length) { slackEl.hidden = true; return; }
    var now = window.SalishTime && window.SalishTime.now ? window.SalishTime.now() : Date.now();
    var slacks = st.events.filter(function (e) { return e.type === "slack"; });
    var cur = null, nxt = null;
    for (var i = 0; i < slacks.length; i++) {
      var t = Date.parse(slacks[i].time_utc);
      if (!cur && Math.abs(t - now) <= HOUR) cur = slacks[i];
      else if (t > now && (!cur || t > Date.parse(cur.time_utc) + HOUR)) { nxt = slacks[i]; break; }
    }
    if (!cur && !nxt) { slackEl.hidden = true; return; }
    var first = cur || nxt, second = cur ? nxt : slacks.filter(function (e) { return Date.parse(e.time_utc) > Date.parse(first.time_utc) + HOUR; })[0];
    var parts = ['<span class="lp-sk-item"><b>' + (cur ? "Slack now" : "Next slack") + "</b> " + esc(clock(Date.parse(first.time_utc))) + (first.label ? " · " + esc(first.label) : "") + "</span>"];
    if (second) parts.push('<span class="lp-sk-item"><b>Following</b> ' + esc(clock(Date.parse(second.time_utc))) + (second.label ? " · " + esc(second.label) : "") + "</span>");
    slackEl.innerHTML = parts.join("");
    slackEl.hidden = false;
  }

  // ---- #138: 1-tap species-to-contour highlight + general cited depth + live WDFW "Check what's open" ----
  function loadSpecies() {
    if (spCache) return Promise.resolve(spCache);
    var p = window.fetchOnce ? window.fetchOnce("./data/species.json") : fetch("./data/species.json", { cache: "no-store" }).then(function (r) { return r.json(); });
    return p.then(function (d) { spCache = d && d.species ? d.species : {}; return spCache; }).catch(function () { return {}; });
  }
  function paintSpeciesBridge(ids) {
    if (!spEl) return;
    if (!ids || !ids.length) { spEl.hidden = true; return; }
    loadSpecies().then(function (map) {
      var id = ids[0], g = map[id];
      if (!g) { spEl.hidden = true; return; }
      var lo = Infinity, hi = -Infinity, srcIdx = null;
      (g.depth || []).forEach(function (d) {
        if (typeof d.min_ft === "number") lo = Math.min(lo, d.min_ft);
        if (typeof d.max_ft === "number") hi = Math.max(hi, d.max_ft);
        if (srcIdx == null && d.source) srcIdx = d.source;
      });
      var srcObj = (g.sources || []).filter(function (s) { return s.n === srcIdx; })[0] || (g.sources || [])[0];
      var srcLabel = srcObj ? (srcObj.kind === "agency" ? "WDFW" : srcObj.title.split(":")[0]) : "cited";
      var rangeTxt = isFinite(lo) && isFinite(hi) ? (lo === hi ? lo : lo + "–" + hi) + " ft" : "";
      var ruleUrl = safeURL(g.rules_links && g.rules_links[0] && g.rules_links[0].url);
      var box = document.querySelector('#layers input[data-layer="bands"]');
      var hlOn = !!(box && box.checked);
      spEl.innerHTML =
        (rangeTxt ? '<p class="lp-sp-depth"><b>' + esc(g.name) + " typical " + esc(rangeTxt) + "</b> (" + esc(srcLabel) + ") · general, not this hole · all-year</p>" : "") +
        '<div class="lp-sp-acts">' +
          '<button type="button" class="lp-hl-btn' + (hlOn ? " on" : "") + '" id="lpHlBtn" aria-pressed="' + String(hlOn) + '">Highlight NOAA contours</button>' +
          '<a class="lp-open-btn" href="' + esc(ruleUrl) + '" target="_blank" rel="noopener noreferrer">Check what\'s open ↗</a>' +
          '<a class="lp-open-btn" href="' + esc(WDFW_EMERG) + '" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
        "</div>";
      spEl.hidden = false;
      var btn = document.getElementById("lpHlBtn");
      if (btn) btn.addEventListener("click", function () {
        var next = btn.getAttribute("aria-pressed") !== "true";
        syncTargetDepth(next);
        btn.setAttribute("aria-pressed", String(next));
        btn.classList.toggle("on", next);
      });
    });
  }

  window.addEventListener("salish:species", function (e) {
    var ids = (e && e.detail && Array.isArray(e.detail.ids)) ? e.detail.ids : [];
    if (ids.length) syncTargetDepth(true);
    else syncTargetDepth(false);
    paintSpeciesBridge(ids);
  });
  ["salish:home", "salish:predictions", "salish:weather", "salish:time"].forEach(function (ev) {
    window.addEventListener(ev, paintLocationAndSlack);
  });
  var bandsBox = document.querySelector('#layers input[data-layer="bands"]');
  if (bandsBox) bandsBox.addEventListener("change", function () {
    var btn = document.getElementById("lpHlBtn");
    if (btn) { btn.setAttribute("aria-pressed", String(bandsBox.checked)); btn.classList.toggle("on", bandsBox.checked); }
  });
  paintLocationAndSlack();
  if (window.SalishSpecies && typeof window.SalishSpecies.selected === "function") {
    var cur = window.SalishSpecies.selected();
    if (cur && cur.length) paintSpeciesBridge(cur);
  }
})();
