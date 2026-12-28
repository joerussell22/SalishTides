// SalishTides species guides and the "What are you after?" filter.
//  - Spot card: a "How to fish here" section with one tab per species.
//  - Top bar "Fish" button: the same guide full screen, without a spot.
//  - Chip row (docked at the top of the bottom sheet): multi-select toggles.
//    Tap a fish to add or remove it; "All" clears. The whole app follows the
//    picks: the depth layer (union of the picked fish's depth ranges, via
//    window.SalishDepth.highlightRanges), the tabs in every card (only the
//    picked fish), and a window event "salish:species"
//    {detail:{ids:[...], id: first pick or "all"}} for other layers.
//    Picks are kept in localStorage "st-species" as a JSON array (the old
//    single-id string is still read).
//  - In-now dots: species whose run is in now (window.SalishRuns.activeNow)
//    get a small dot and sort first, unless the Layers toggle "Show what's
//    running now" is off (localStorage "st-innow" = "0"; window event
//    "salish:innow" {detail:{on}}).
// Reads ./data/species.json (built by scripts/build_species.py from
// data/species/*.json). Every fact shown links to its numbered source.
// Self-contained: injects its own styles.
(function () {
  "use strict";
  var TABS = [
    { id: "chinook", label: "Chinook", color: "#8FB8DE" },
    { id: "coho", label: "Coho", color: "#C9D6E3" },
    { id: "pink", label: "Pink", color: "#E9A6B8" },
    { id: "chum", label: "Chum", color: "#B7A6E0" },
    { id: "sockeye", label: "Sockeye", color: "#E0715F" },
    { id: "halibut", label: "Halibut", color: "#D8C08A" },
    { id: "lingcod", label: "Lingcod", color: "#7FC79A" }
  ];
  var MAX_FT = 300, KEY = "st-species", uid = 0, dataP = null, data = null, loadFailed = false;
  var GENERIC = { point: 1, pt: 1, head: 1, sound: 1, bay: 1, island: 1, the: 1, of: 1, wa: 1, west: 1, east: 1, north: 1, south: 1, buoy: 1, strait: 1, de: 1, juan: 1, fuca: 1, "c-man": 1, cman: 1, area: 1, new: 1 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https?:\/\//i.test(u || "") ? u : "#"; }
  function tabById(id) { return TABS.filter(function (t) { return t.id === id; })[0]; }
  function load() {
    if (!dataP) {
      loadFailed = false;
      dataP = (window.fetchOnce ? window.fetchOnce("./data/species.json") : fetch("./data/species.json", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }))
        .then(function (d) { data = d; return d; })
        .catch(function () { loadFailed = true; dataP = null; data = { species: {} }; return data; });
    }
    return dataP;
  }
  function loadWhenNeeded() {
    if (window.SalishFetch && !window.SalishFetch.detailsReady()) {
      return new Promise(function (resolve) { window.SalishFetch.whenDetails(function () { resolve(load()); }); });
    }
    return load();
  }

  // ---- runs in now (from runs.js, if loaded) ----
  function runsNow() {
    var R = window.SalishRuns, out = {};
    if (!R || typeof R.activeNow !== "function") return null;
    try {
      var list = R.activeNow(new Date(window.SalishTime ? window.SalishTime.now() : Date.now())) || []; // a Date lets runs.js handle odd-year pinks
      list.forEach(function (r) {
        var id = r && String(r.species || "").toLowerCase();
        if (!tabById(id)) return;
        (out[id] = out[id] || []).push(r.name || "");
      });
    } catch (e) { return null; }
    return out;
  }

  // ---- shared selection: any number of species, remembered ----
  // [] means no filter ("All"); card tabs then open on the first in-season fish.
  function normPicks(arr) {
    return (Array.isArray(arr) ? arr : []).filter(function (id, i, a) { return tabById(id) && a.indexOf(id) === i; });
  }
  function parsePicks(v) {
    if (v == null || v === "" || v === "all") return [];
    if (String(v).charAt(0) === "[") { try { return normPicks(JSON.parse(v)); } catch (e) { return []; } }
    return normPicks([v]); // old format: one id
  }
  var picks = (function () { try { return parsePicks(localStorage.getItem(KEY)); } catch (e) { return []; } })();
  var focusId = null; // a fish to open card tabs on without filtering anything (What's hot cards)
  var NOW_KEY = "st-innow";
  var showNow = (function () { try { return localStorage.getItem(NOW_KEY) !== "0"; } catch (e) { return true; } })();
  var listeners = [];
  function firstOrAll() { return picks.length ? picks[0] : "all"; }
  function isPicked(id) { return !picks.length || picks.indexOf(id) >= 0; }
  function depthRange(id) {
    var g = data && data.species && data.species[id];
    if (!g || !g.depth || !g.depth.length) return null;
    var lo = Infinity, hi = -Infinity;
    g.depth.forEach(function (d) {
      if (typeof d.min_ft === "number") { lo = Math.min(lo, d.min_ft); hi = Math.max(hi, d.min_ft); }
      if (typeof d.max_ft === "number") { lo = Math.min(lo, d.max_ft); hi = Math.max(hi, d.max_ft); }
    });
    return isFinite(lo) && isFinite(hi) ? [lo, hi] : null;
  }
  function depthSummary(id) {
    var g = data && data.species && data.species[id], r = depthRange(id);
    if (!g || !r) return "";
    var nums = (g.depth || []).filter(function (d) { return typeof d.min_ft === "number" || typeof d.max_ft === "number"; });
    var mllw = nums.length && nums.every(function (d) { return !!d.near_bottom; });
    return (r[0] === r[1] ? r[0] : r[0] + "–" + r[1]) + (mllw ? " ft MLLW" : " ft");
  }
  function speciesRunsHTML(spId) {
    var R = window.SalishRuns;
    if (!R || typeof R.runs !== "function") return "";
    var list = (R.runs() || []).filter(function (r) { return r && r.species === spId; });
    if (!list.length) return "";
    var mon = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
    var curM = window.SalishTime ? window.SalishTime.pt(window.SalishTime.now()).m : new Date().getMonth() + 1;
    var c = (R.colors && R.colors[spId]) || "var(--st-signal-active)";
    var head = '<tr><th class="spn">Run</th>' + mon.map(function (m) { return "<th>" + m + "</th>"; }).join("") + "</tr>";
    var rows = list.map(function (r) {
      var byM = {}; (r.months || []).forEach(function (x) { byM[x.m] = x.s; });
      // Same rule as the Run calendar (runs.js runParity): a parity run is named as one, so the odd-year pink rows never read as a run every summer.
      var par = r.year_parity || (r.odd_years_only ? "odd" : "any"), parTx = par === "odd" ? "odd years only" : par === "even" ? "even years only" : "";
      return '<tr style="--c:' + esc(c) + '"><th class="spn"><button type="button" class="tap-link" data-sp-run="' + esc(r.id) + '"' + (parTx ? ' aria-label="' + esc(r.name + ", " + parTx) + '"' : "") + ">" + esc(r.name) +
        (parTx ? '<small class="sp-par">' + parTx + "</small>" : "") + "</button></th>" +
        mon.map(function (m, i) {
          var s = byM[i + 1] || 0;
          return '<td class="' + (s ? "on s" + s : "") + (i + 1 === curM ? " cur" : "") + '"><i></i></td>';
        }).join("") + "</tr>";
    }).join("");
    return section("12-month runs", '<table class="rb-cal" aria-label="12-month runs">' + head + rows + "</table>");
  }
  function tuneMap() {
    var D = window.SalishDepth;
    if (!D) return false;
    var ids = picks.length ? picks : focusId ? [focusId] : [];
    var rs = ids.map(depthRange).filter(Boolean);
    try {
      if (rs.length && D.highlightRanges) D.highlightRanges(rs);
      else if (rs.length && D.highlight) D.highlight(rs[0][0], rs[0][1]);
      else if (D.clear) D.clear();
    } catch (e) { /* depth layer not ready yet */ return false; }
    return true;
  }
  function fire(initial) {
    try { window.dispatchEvent(new CustomEvent("salish:species", { detail: { ids: picks.slice(), id: firstOrAll(), initial: !!initial } })); } catch (e) { /* old browser */ }
  }
  // hint: a fish just added, so open guides can jump to its tab.
  function setPicks(list, from, hint) {
    var next = normPicks(list), changed = next.join() !== picks.join();
    picks = next; focusId = null;
    try { localStorage.setItem(KEY, JSON.stringify(picks)); } catch (e) { /* private mode */ }
    tuneMap();
    listeners.forEach(function (fn) { if (fn !== from) fn(picks.slice(), hint || null); });
    if (changed) fire();
  }
  function select(id, from) { setPicks(!id || id === "all" ? [] : [id], from, id); } // legacy: just this fish, or "all"
  function toggle(id) {
    if (!id || id === "all") return setPicks([]);
    var n = picks.slice(), i = n.indexOf(id);
    if (i >= 0) n.splice(i, 1); else n.push(id);
    setPicks(n, null, i >= 0 ? null : id);
  }
  // Point the guides and the depth glow at one fish without filtering the app.
  function focus(id) {
    if (!tabById(id)) return;
    if (picks.length) { if (picks.indexOf(id) >= 0) listeners.forEach(function (fn) { fn(picks.slice(), id); }); return; }
    focusId = id;
    tuneMap();
    listeners.forEach(function (fn) { fn(picks.slice(), id); });
  }
  function onSelect(fn) { listeners.push(fn); return fn; }
  function offSelect(fn) { listeners = listeners.filter(function (f) { return f !== fn; }); }
  function defaultTab() {
    if (picks.length) return picks[0];
    if (focusId) return focusId;
    var now = runsNow();
    if (now) for (var i = 0; i < TABS.length; i++) if (now[TABS[i].id]) return TABS[i].id;
    return "chinook";
  }
  function nowMarks() { return showNow ? runsNow() : null; }
  var nowFns = [];
  function setShowNow(on) {
    on = on !== false;
    if (on === showNow) return;
    showNow = on;
    try { localStorage.setItem(NOW_KEY, on ? "1" : "0"); } catch (e) { /* private mode */ }
    var box = document.getElementById("spNow");
    if (box) box.checked = on;
    nowFns.forEach(function (fn) { fn(on); });
    try { window.dispatchEvent(new CustomEvent("salish:innow", { detail: { on: on } })); } catch (e) { /* old browser */ }
  }

  // ---- styles ----
  var css = [
    ".st-coho-depth{border:1px solid var(--st-border-interactive);border-radius:16px;overflow:hidden;font:500 14px/1.5 Inter,system-ui,sans-serif;color:var(--st-ink-chalk)}",
    ".st-coho-depth .cd-head,.st-coho-depth .cd-bar,.st-coho-depth label{display:flex;align-items:center;gap:8px}",
    ".st-coho-depth .cd-head{padding:8px;background:var(--st-board-pill)}",
    ".st-coho-depth button,.st-coho-depth select{min-height:44px;border:1px solid var(--st-border-interactive);border-radius:12px;background:var(--st-board-elevated);color:inherit;font:650 14px/1.25 Inter,system-ui,sans-serif;cursor:pointer}",
    ".st-coho-depth [data-coho-step]{width:44px;flex:none;font-size:28px}",
    ".st-coho-depth select{min-width:0;flex:1;padding:0 8px;text-align:center;text-overflow:ellipsis}",
    ".st-coho-depth .cd-window{overflow:auto;background:#061726}",
    ".st-coho-depth canvas{display:block;width:100%;height:auto;max-width:none}",
    ".st-coho-depth .large canvas{width:1254px}",
    ".st-coho-depth .cd-bar{padding:8px 12px 0;flex-wrap:wrap}",
    ".st-coho-depth .cd-zoom{margin-left:auto;padding:0 12px}",
    ".st-coho-depth .st-coho-range{font-size:20px;color:var(--st-signal-active);white-space:nowrap}",
    ".st-coho-depth .cd-note{padding:4px 12px 12px;min-height:44px}",
    ".st-coho-depth details{border-top:1px solid var(--st-divider-passive);padding:0 12px}",
    ".st-coho-depth summary{cursor:pointer;line-height:1.4;min-height:44px;box-sizing:border-box;padding:12px 0;font-weight:700}",
    ".st-coho-depth a{color:var(--st-signal-active)}",
    ".st-coho-depth label{min-height:44px;cursor:pointer}",
    ".st-coho-depth input{accent-color:var(--st-signal-active)}",
    ".st-coho-depth [type=range]{flex:1;min-width:0;height:44px}",
    ".st-coho-depth [type=checkbox]{width:20px;height:20px;flex:none}",
    ".st-coho-depth :focus-visible{outline:2px solid var(--st-signal-active);outline-offset:-2px}",
    ".st-coho-depth .st-coho-compare[open]{padding-bottom:12px}",
    ".sp{margin:18px -16px 0;padding:16px 16px 4px;border-top:1px solid var(--st-divider-passive)}",
    ".sp-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 10px}",
    ".sp-h h4{margin:0;font-family:var(--st-font-display);font-size:16px;font-weight:700;letter-spacing:-.01em;color:var(--st-ink-display)}",
    ".sp-h span{font-size:12px;color:var(--muted)}",
    ".sp-tabs{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x proximity;padding:4px;margin:0 -4px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch;",
    "  border-radius:var(--st-radius-pill);background:var(--st-board-pill);border:1px solid var(--st-divider-passive)}",
    ".sp-tabs::-webkit-scrollbar{display:none}",
    ".sp-tab{position:relative;flex:0 0 auto;scroll-snap-align:start;display:inline-flex;align-items:center;gap:7px;height:44px;padding:0 16px;border-radius:var(--st-radius-pill);border:1px solid transparent;",
    "  background:transparent;color:var(--st-ink-muted);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .2s,color .2s,border-color .2s,box-shadow .2s}",
    ".sp-tab:hover{color:var(--st-ink-chalk);background:var(--st-signal-active-soft)}",
    ".sp-tab:focus-visible{outline:2px solid var(--teal);outline-offset:1px}",
    ".sp-tab i{width:8px;height:8px;border-radius:50%;background:var(--c);opacity:.85}",
    ".sp-tab[aria-selected=true],.sp-tab[aria-pressed=true]{color:var(--st-inv-ink);background:var(--st-inv-bg);border-color:var(--st-inv-bg)}",
    ".sp-tab[aria-selected=true] i,.sp-tab[aria-pressed=true] i{opacity:1}",
    ".sp-tab.soon{opacity:.62}",
    ".sp-tab .now{position:absolute;top:7px;right:7px;width:7px;height:7px;border-radius:50%;background:var(--st-signal-active);box-shadow:0 0 0 2px var(--st-board-elevated);animation:spnow 2.4s ease-in-out infinite}",
    "@keyframes spnow{50%{box-shadow:0 0 0 2px var(--st-board-elevated),0 0 10px var(--st-signal-active)}}",
    ".sp-pane{animation:spfade .28s ease both}",
    "@keyframes spfade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
    ".sp-one{font-size:16px;font-weight:600;margin:2px 0 4px;color:var(--st-ink-chalk)}",
    ".sp-aka{font-size:14px;color:var(--st-ink-muted);margin:0 0 8px}",
    ".sp-acts{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}",
    ".sp-act{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:var(--st-radius-pill);border:1px solid var(--st-border-interactive);background:var(--st-board-pill);color:var(--st-ink-chalk);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none}",
    ".sp-act:hover{border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".sp-act:focus-visible{outline:2px solid var(--st-signal-active);outline-offset:2px}",
    ".sp-act.pri{border-color:var(--st-signal-active);background:var(--st-signal-active-soft);color:var(--st-signal-active)}",
    ".sp-act.now{border-color:var(--st-live-border,var(--st-signal-active));background:var(--st-signal-active-soft);color:var(--st-live-ink,var(--st-signal-active))}",
    ".sp-act .sp-ndot{width:8px;height:8px;border-radius:50%;background:var(--st-live-ink,var(--st-signal-active));flex:0 0 auto}",
    ".sp-sec{margin:16px 0 0}",
    ".sp-sec>h3,.sp-sec>h5{margin:0 0 8px;font:700 12px/1 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted,#94A3B8)}",
    ".sp-fold{border-top:1px solid var(--st-chalk-line,rgba(241,245,249,.14));padding-top:4px}",
    ".sp-fold>summary{list-style:none;display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}",
    ".sp-fold>summary::-webkit-details-marker{display:none}",
    ".sp-fold>summary h3,.sp-fold>summary h5{margin:0;font:700 12px/1 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted,#94A3B8)}",
    ".sp-fold>summary span{font:700 12px/1 Inter,system-ui,sans-serif;padding:4px 8px;border-radius:999px;background:rgba(241,245,249,.08);color:var(--st-chalk-muted,#94A3B8)}",
    ".sp-fold>summary::after{content:'';margin-left:auto;width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);transition:transform .2s}",
    ".sp-fold[open]>summary::after{transform:rotate(-135deg)}",
    ".sp-fold[open]>summary{margin-bottom:6px}",
    ".sp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}",
    ".sp-list li{font-size:14px;line-height:1.45}",
    ".sp-tile{padding:10px 0;border-top:1px solid var(--st-chalk-line)}",
    ".sp-tile:first-child{border-top:0;padding-top:2px}",
    ".sp-tile b{display:block;font-size:14px;margin-bottom:2px;color:var(--st-ink-chalk)}",
    ".sp-tile.here{border-left:3px solid var(--st-signal-active);padding-left:10px}",
    ".sp-badge{display:inline-block;margin-left:6px;padding:3px 8px;border-radius:var(--st-radius-pill);font:700 12px/1 Inter,system-ui,sans-serif;letter-spacing:.06em;vertical-align:1px;background:var(--st-board-elevated);border:1px solid var(--st-divider-passive);color:var(--st-ink-muted)}",
    ".sp-badge.here{background:var(--st-cta-bg);border-color:var(--st-cta-bg);color:var(--st-cta-ink)}",
    ".sp-badge.easy{background:var(--st-signal-active-soft);border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".sp-speed{display:inline-flex;align-items:center;gap:6px;margin-top:6px;padding:5px 10px;border-radius:var(--st-radius-pill);background:var(--st-signal-active-soft);color:var(--st-signal-active);font:600 12px/1 var(--st-font-mono);font-variant-numeric:tabular-nums}",
    ".sp-speed svg{width:14px;height:14px}",
    ".sp sup a,.sp-src a{color:var(--st-signal-active);text-decoration:none}",
    ".sp sup{font-size:12px;margin-left:2px;font-weight:700}",
    ".sp-depth{display:block;width:100%;height:auto;margin:4px 0 0;border-radius:var(--st-radius-control)}",
    ".sp-depth .sp-dgrid{stroke:var(--st-divider-passive);stroke-width:1}",
    ".sp-depth .sp-dgrid.maj{stroke:var(--st-border-interactive)}",
    ".sp-depth .sp-badge-bg{fill:var(--st-signal-warn-soft);stroke:var(--st-signal-warn);stroke-width:1.5}",
    "html[data-theme=light] .sp-depth .sp-dgrid{stroke:rgba(15,23,42,.10)}",
    "html[data-theme=light] .sp-depth .sp-dgrid.maj{stroke:rgba(15,23,42,.18)}",
    "html[data-theme=light] .sp-depth .sp-badge-bg{fill:var(--st-amber-tint);stroke:var(--st-amber-ink)}",
    ".sp-dtags{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--st-divider-passive)}",
    ".sp-dtags li{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px 0;border-bottom:1px solid var(--st-divider-passive);font-size:14px;line-height:1.3}",
    ".sp-dtags li.qual{align-items:flex-start}",
    ".sp-dnote{display:block;margin-top:3px;font-weight:400;font-size:14px;color:var(--st-ink-muted);line-height:1.4}",
    ".sp-dnum{flex:0 0 22px;height:22px;border-radius:50%;display:grid;place-items:center;background:var(--st-signal-warn-soft);border:1.5px solid var(--st-signal-warn);color:var(--st-ink-chalk);font:700 12px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}",
    ".sp-dnum.txt{background:var(--st-board-elevated);border-style:dashed;border-color:var(--st-ink-muted);color:var(--st-ink-muted)}",
    "html[data-theme=light] .sp-dnum{background:var(--st-amber-tint);border-color:var(--st-amber-ink);color:#0F172A}",
    ".sp-dlab{flex:1 1 auto;min-width:0;color:var(--text);font-weight:600}",
    ".sp-drng{flex:0 0 auto;color:var(--st-signal-active);font:600 12px/1 var(--st-font-mono);font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".sp-dbot{flex:0 0 auto;color:var(--muted);font-size:12px;white-space:nowrap}",
    ".sp-why{margin:4px 0 0}",
    ".sp-why>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border-radius:var(--st-radius-pill);border:1px solid var(--st-border-interactive);background:var(--st-board-pill);color:var(--st-signal-active);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".sp-why>summary::-webkit-details-marker{display:none}",
    ".sp-why[open]>summary .sp-wcar{transform:rotate(180deg)}",
    ".sp-wcar{display:inline-block;transition:transform .2s}",
    ".sp-why ul{margin:8px 0 8px}",
    ".sp-src{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:14px}",
    ".sp-src li{display:flex;gap:8px;border-radius:10px}",
    ".sp-src .n{flex:0 0 22px;height:22px;border-radius:50%;display:grid;place-items:center;background:var(--st-board-pill);border:1px solid var(--st-divider-passive);font:700 12px/1 Inter,system-ui,sans-serif;color:var(--st-ink-chalk)}",
    ".sp-src .meta{color:var(--muted);font-size:12px}",
    ".sp-soon{display:flex;gap:12px;align-items:center;padding:18px 16px;border-radius:var(--st-radius-card);border:1px dashed var(--st-border-interactive);background:var(--st-board-pill);color:var(--st-ink-muted);font-size:14px}",
    ".sp-soon svg{flex:0 0 28px;height:28px;opacity:.8}",
    ".sp-rules{display:flex;flex-wrap:wrap;gap:8px}",
    ".sp-rules a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:var(--st-radius-pill);border:1px solid var(--st-signal-active);background:var(--st-board-pill);color:var(--st-signal-active);font-size:14px;font-weight:600;text-decoration:none}",
    ".sp-note{font-size:12px;color:var(--muted);margin:8px 0 0}",
    // chip row: multi-select toggles docked at the top of the bottom sheet.
    ".spm{margin:0 -16px;position:relative}",
    ".spm .sp-tabs{margin:0;gap:8px;padding:4px 16px;border:0;border-radius:0;background:none;box-shadow:none;scroll-snap-type:none}",
    ".spm .sp-tab{height:36px;padding:0 12px;gap:6px;font-size:14px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:var(--muted)}",
    ".spm .sp-tab::after{content:'';position:absolute;inset:-4px -4px}",
    ".spm .sp-tab:hover{background:rgba(255,255,255,.08)}",
    ".spm .sp-tab[aria-pressed=true]{color:#fff;background:color-mix(in srgb,var(--c) 22%,#141B23);border-color:color-mix(in srgb,var(--c) 75%,transparent);box-shadow:none}",
    ".spm .sp-tab[data-id=all][aria-pressed=true]{background:rgba(95,179,163,.18);border-color:rgba(95,179,163,.7)}",
    ".spm .sp-tab .now{top:3px;right:3px;width:6px;height:6px;box-shadow:0 0 0 2px #171E26}",
    ".spm .sp-tab .ck{display:none;width:12px;height:12px;margin-left:-2px}",
    ".spm .sp-tab[aria-pressed=true]:not([data-id=all]) .ck{display:block}",
    ".spm .sp-tab[aria-pressed=true]:not([data-id=all]) i{display:none}",
    ".spm.float{position:fixed;left:8px;right:8px;bottom:8px;z-index:3;margin:0;border-radius:16px;background:rgba(15,20,26,.82)}",
    // full-screen guide
    ".spf{position:fixed;inset:0;z-index:30;display:flex;justify-content:center;background:color-mix(in srgb,var(--st-canvas-obsidian) 76%,transparent);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .25s}",
    ".spf.open{opacity:1}",
    ".spf-in{position:relative;width:100%;max-width:720px;height:100%;overflow:auto;background:var(--st-board-elevated);color:var(--st-ink-chalk);",
    "  border-left:1px solid var(--st-divider-passive);border-right:1px solid var(--st-divider-passive);transform:translateY(24px);transition:transform .32s cubic-bezier(.2,.8,.2,1)}",
    ".spf.open .spf-in{transform:none}",
    ".spf-top{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(env(safe-area-inset-top) + 14px) 16px 12px;",
    "  background:var(--st-board-elevated);border-bottom:1px solid var(--st-divider-passive)}",
    ".spf-top h2{margin:0;font-family:var(--st-font-display);font-size:20px;font-weight:750;letter-spacing:-.02em;color:var(--st-ink-display)}",
    ".spf-top p{margin:2px 0 0;font-size:14px;color:var(--muted)}",
    ".spf-x{flex:0 0 44px;width:44px;height:44px;border-radius:50%;border:1px solid var(--st-border-interactive);background:var(--st-board-pill);color:var(--st-ink-chalk);font-size:20px;line-height:1;cursor:pointer}",
    ".spf .sp{margin:0;border:0;padding:12px 16px calc(env(safe-area-inset-bottom) + 24px)}",
    ".rb-cal .tap-link:has(.sp-par){flex-wrap:wrap;align-content:center}.rb-cal .sp-par{display:block;flex:0 0 100%;font-size:12px;font-weight:600;color:var(--muted);text-decoration:none}",
    ".spf .sp-h{display:none}",
    ".spf .sp-tabs{position:sticky;top:var(--spf-top-h,calc(env(safe-area-inset-top) + 82px));z-index:1;background:var(--st-board-pill);border-color:var(--st-border-interactive)}",
    "@media (min-width:900px){.spf{padding:32px 0}.spf-in{height:auto;max-height:100%;border-radius:var(--st-radius-panel);border:1px solid var(--st-border-interactive);box-shadow:var(--lift-lg)}.spf-top{border-radius:var(--st-radius-panel) var(--st-radius-panel) 0 0}}",
    "@media (prefers-reduced-motion:reduce){.sp-pane,.spf,.spf-in,.spm,.sp-tab .now{animation:none;transition:none}}"
  ].join("\n");
  var st = document.createElement("style");
  st.id = "species-css";
  st.textContent = css;
  document.head.appendChild(st);

  // ---- helpers ----
  function cite(item) {
    var s = item && item.source;
    if (s == null) return "";
    var arr = Array.isArray(s) ? s : [s];
    return arr.map(function (n) { return '<sup><a href="#" data-src="' + esc(n) + '" aria-label="Source ' + esc(n) + '">[' + esc(n) + "]</a></sup>"; }).join("");
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9\- ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function tokens(s) { return norm(s).split(" ").filter(function (w) { return w.length > 2 && !GENERIC[w]; }); }
  function matches(place, spot) {
    var a = norm(place), b = norm(spot);
    if (!a || !b) return false;
    if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
    var tb = tokens(spot);
    return tokens(place).some(function (w) { return tb.indexOf(w) >= 0; });
  }
  function section(title, inner) { return inner ? '<div class="sp-sec"><h3>' + esc(title) + "</h3>" + inner + "</div>" : ""; }
  // Secondary detail folds away so the card stays short; tap to open.
  function fold(title, inner, count, open) {
    return inner ? '<details class="sp-sec sp-fold"' + (open ? " open" : "") + '><summary><h3>' + esc(title) + "</h3>" + (count ? "<span>" + count + "</span>" : "") + "</summary>" + inner + "</details>" : "";
  }
  function whereTile(w, here, spId) {
    var T = window.SalishTap;
    var placeEl = T && T.placeTagHTML
      ? T.placeTagHTML(w.place, { marine_area: w.marine_area, context: "species", spId: spId })
      : "<b>" + esc(w.place) + "</b>";
    var maEl = w.marine_area
      ? (T && T.resolvePlace && T.resolvePlace("Marine Area " + w.marine_area)
        ? ' <button type="button" class="tap-tag" data-tap-place="Marine Area ' + esc(w.marine_area) + '" data-tap-ctx="species" data-tap-spid="' + esc(spId || "") + '" aria-label="Show Marine Area ' + esc(w.marine_area) + ' on the map"><span>MA ' + esc(w.marine_area) + "</span></button>"
        : '<span class="sp-badge">MA ' + esc(w.marine_area) + "</span>")
      : "";
    return '<li class="sp-tile' + (here ? " here" : "") + '"><div class="rs-where" style="margin-bottom:6px">' + placeEl +
      (here ? '<span class="sp-badge here">THIS PLACE</span>' : "") + maEl + "</div>" +
      esc(w.text) + cite(w) + "</li>";
  }
  function simpleList(items) {
    if (!items || !items.length) return "";
    return '<ul class="sp-list">' + items.map(function (it) { return "<li>" + esc(it.text) + cite(it) + "</li>"; }).join("") + "</ul>";
  }
  function scrollIntoRow(row, b) {
    var l = b.offsetLeft - 4, r = l + b.offsetWidth + 8;
    if (l < row.scrollLeft || r > row.scrollLeft + row.clientWidth) row.scrollTo({ left: Math.max(0, l - 24), behavior: "smooth" });
  }

  // Depth band chart: surface (0 ft) to 300 ft, one lane per depth range.
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function rangeText(b) {
    var lo = isNum(b.min_ft), hi = isNum(b.max_ft);
    // MLLW is the chart/seafloor datum. near_bottom bands are bottom depths; suspended and lake bands are feet below the live surface.
    var unit = b.near_bottom ? " ft MLLW" : " ft";
    return lo && hi ? (b.min_ft === b.max_ft ? b.min_ft + unit : b.min_ft + "–" + b.max_ft + unit) : lo ? b.min_ft + "+" + unit : hi ? "to " + b.max_ft + unit : "";
  }
  // Troll-speed chip from troll_speed_kt [min, max]. A 0 floor is the source's "under N" (motor mooching: "under 2 mph"),
  // not a speed of zero, and min = max is one speed: say "Troll under 1.7 kt" / "Troll about 0.7 kt", never "0.0–1.7" or "0.7–0.7".
  function speedText(ts) {
    if (!Array.isArray(ts) || ts.length !== 2 || !isNum(ts[0]) || !isNum(ts[1]) || ts[1] <= 0 || ts[0] > ts[1]) return "";
    var f = function (v) { return Number(v).toFixed(1); };
    if (ts[0] <= 0) return "Troll under " + f(ts[1]) + " kt";
    if (f(ts[0]) === f(ts[1])) return "Troll about " + f(ts[1]) + " kt";
    return "Troll " + f(ts[0]) + "–" + f(ts[1]) + " kt";
  }
  function depthChart(all, width) {
    var bands = [];
    all.forEach(function (b) {
      if (isNum(b.min_ft) || isNum(b.max_ft)) {
        bands.push({
          n: bands.length + 1,
          label: b.label,
          near_bottom: !!b.near_bottom,
          min_ft: isNum(b.min_ft) ? b.min_ft : 0,
          open_top: !isNum(b.min_ft),
          max_ft: isNum(b.max_ft) ? b.max_ft : MAX_FT + 1,
          txt: rangeText(b)
        });
      }
    });
    if (!bands.length) return "";
    var W = Math.round(Math.max(320, Math.min(width || 340, 620)));
    var L = 52, R = 14, surfY = 62, botY = 236, H = 264;
    var y = function (ft) { return surfY + Math.min(Math.max(ft, 0), MAX_FT) / MAX_FT * (botY - surfY); };
    var pw = W - L - R;
    var grid = "";
    for (var f = 50; f <= MAX_FT; f += 50) {
      var gy = y(f).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="sp-dgrid' + (f % 100 === 0 ? " maj" : "") + '"/>' +
        '<text x="' + (L - 8) + '" y="' + (+gy + 4).toFixed(1) + '" text-anchor="end" class="chalk-unit">' + f + (f === MAX_FT ? " ft" : "") + "</text>";
    }
    grid += '<text x="' + (L - 8) + '" y="' + (surfY + 4) + '" text-anchor="end" class="chalk-unit">0 ft</text>';
    grid += '<text x="' + (W - R) + '" y="' + (H - 8) + '" text-anchor="end" class="chalk-unit">Scale: 0–300 ft</text>';
    // Surface line (cyan dashed) + colored-pencil skiff (silver hull + gold downrigger rod, §25.10)
    var patId = "st-pd-water-" + (++uid);
    var defs = '<defs><pattern id="' + patId + '" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">' +
      '<line x1="0" y1="0" x2="0" y2="7" class="pencil-hatch-cyan"/></pattern></defs>';
    var waterCol = '<rect x="' + L + '" y="' + surfY + '" width="' + pw + '" height="' + (botY - surfY) + '" class="pencil-water-ebb"/>';
    var surf = '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + surfY + '" y2="' + surfY + '" class="chalk-cyan-line" stroke-dasharray="6 4"/>' +
      '<text x="' + (W - R) + '" y="' + (surfY - 7) + '" text-anchor="end" class="chalk-cyan-tx">SURFACE</text>' +
      '<g transform="translate(' + (L + 8) + ',' + surfY + ')">' +
      '<path d="M0 -8 Q4 0 11 1 L44 1 L46 -6 L38 -7 L14 -7 Z" class="pencil-silver"/>' +
      '<path d="M18 -7 L21 -15 L33 -15 L35 -7" class="chalk-ink"/>' +
      '<path d="M41 -7 L51 -16" class="pencil-gold-line"/>' +
      '<circle cx="51" cy="-16" r="1.6" class="pencil-gold-dot"/>' +
      "</g>";
    // Vertical depth zone columns (1..N): cyan pencil-hatched bands + pencil grey-green fish marks (§25.10) + gold callout badges
    var n = bands.length, pad = Math.min(18, pw / (n * 3)), span = pw - pad * 2;
    var step = n > 1 ? span / n : span, barW = Math.max(16, Math.min(30, step * 0.50));
    var cols = bands.map(function (b, i) {
      var cx = L + pad + step * (i + 0.5);
      var y0 = y(b.min_ft), y1 = y(Math.min(b.max_ft, MAX_FT));
      var bh = Math.max(8, y1 - y0), bx = cx - barW / 2, deep = b.max_ft > MAX_FT;
      var badgeY = 22;
      var out = '<line x1="' + cx.toFixed(1) + '" y1="' + (badgeY + 10) + '" x2="' + cx.toFixed(1) + '" y2="' + y0.toFixed(1) + '" class="chalk-leader"/>';
      out += '<rect x="' + bx.toFixed(1) + '" y="' + y0.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" class="chalk-cyan" stroke-width="1.4"' + (b.open_top ? ' stroke-dasharray="4 3"' : "") + "/>";
      out += '<rect x="' + (bx + 1).toFixed(1) + '" y="' + (y0 + 1).toFixed(1) + '" width="' + Math.max(2, barW - 2).toFixed(1) + '" height="' + Math.max(2, bh - 2).toFixed(1) + '" rx="2" fill="url(#' + patId + ')" opacity="0.7"/>';
      out += '<line x1="' + (bx - 2).toFixed(1) + '" x2="' + (bx + barW + 2).toFixed(1) + '" y1="' + y0.toFixed(1) + '" y2="' + y0.toFixed(1) + '" class="chalk-ink"/>';
      // Small pencil grey-green fish silhouette inside bands tall enough to frame it cleanly (§25.10)
      if (bh >= 22 && barW >= 18) {
        var fy = y0 + bh * 0.52;
        out += '<g transform="translate(' + cx.toFixed(1) + ',' + fy.toFixed(1) + ')">' +
          '<path d="M-7 0 Q-2 -4.2 4 -1.5 L8 -3.8 L6.2 0 L8 3.8 L4 1.5 Q-2 4.2 -7 0 Z" class="pencil-fish"/>' +
          '<circle cx="-4.2" cy="-0.6" r="0.7" fill="#F1F5F9"/></g>';
      }
      // Local bottom bracket right at max_ft (never implying bottom is fixed at 300 ft)
      if (b.near_bottom) {
        var by = (y0 + bh).toFixed(1);
        out += '<line x1="' + (bx - 5).toFixed(1) + '" x2="' + (bx + barW + 5).toFixed(1) + '" y1="' + by + '" y2="' + by + '" class="chalk-ink"/>' +
          '<path d="M' + (bx - 3).toFixed(1) + " " + (+by + 4).toFixed(1) + " l4 -4 M" + (cx - 2).toFixed(1) + " " + (+by + 4).toFixed(1) + " l4 -4 M" + (bx + barW - 1).toFixed(1) + " " + (+by + 4).toFixed(1) + ' l4 -4" class="chalk-leader"/>';
      }
      if (deep) {
        out += '<path d="M' + (cx - 4).toFixed(1) + " " + (botY - 3) + " L" + cx.toFixed(1) + " " + (botY + 3) + " L" + (cx + 4).toFixed(1) + " " + (botY - 3) + '" class="chalk-cyan-line"/>';
      }
      out += '<circle cx="' + cx.toFixed(1) + '" cy="' + badgeY + '" r="10" class="sp-badge-bg"/>' +
        '<text x="' + cx.toFixed(1) + '" y="' + (badgeY + 4) + '" text-anchor="middle" class="chalk-label">' + b.n + "</text>";
      return out;
    }).join("");
    return '<svg class="sp-depth st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Depth cross-section, surface to 300 feet: ' +
      esc(bands.map(function (b) { return b.n + ". " + (b.label ? b.label + " " : "") + b.txt + (b.near_bottom ? " near bottom" : ""); }).join("; ")) + '">' +
      defs + '<rect x="0.5" y="0.5" width="' + (W - 1) + '" height="' + (H - 1) + '" rx="8" class="bb-bg"/>' +
      waterCol + grid + surf + cols + "</svg>";
  }

  var SPEED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/></svg>';
  var SOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12c3-4 7-6 11-6 3.5 0 6 2.5 7 6-1 3.5-3.5 6-7 6-4 0-8-2-11-6z"/><path d="M3 12 1 8M3 12l-2 4"/><circle cx="16" cy="11" r=".9" fill="currentColor"/></svg>';

  // The artwork is a teaching example. Keep other species, bottom datums,
  // missing or open-ended ranges and future deeper records on the generic chart.
  function useCohoArt(rows) {
    return rows.length && rows.every(function(d) {
      return !d.near_bottom && isNum(d.min_ft) && isNum(d.max_ft) &&
        d.min_ft >= 0 && d.max_ft >= d.min_ft && d.max_ft <= 100;
    });
  }
  function cohoPlate(g,comparison) {
    var options = g.depth.map(function(b,i) {
      return '<option value="' + i + '"' + (b.label === "First light" ? " selected" : "") + '>' + esc(b.label) + '</option>';
    }).join("");
    var gear = (g.gear || []).find(function(d) {return d.item === "Flasher + spoon";});
    return '<div class="st-coho-depth"><div class="cd-head">' +
      '<button type="button" aria-label="Previous coho example" data-coho-step="-1">‹</button>' +
      '<select class="st-coho-picker" aria-label="Coho fishing conditions">' + options + '</select>' +
      '<button type="button" aria-label="Next coho example" data-coho-step="1">›</button></div>' +
      '<div class="cd-window"><canvas width="1672" height="1276" role="img" class="cd-art"></canvas></div>' +
      '<div class="cd-bar"><b class="st-coho-range"></b><span class="cd-kind"></span>' +
      '<button type="button" class="cd-zoom" aria-pressed="false">Enlarge</button></div>' +
      '<div class="cd-note" aria-live="polite"></div>' +
      '<details class="st-coho-gear"><summary>Adjust the rig</summary>' +
      '<label class="cd-slider">Leader<input type="range" aria-label="Leader length in inches" min="30" max="40" value="36" step="1"><output>36 in</output></label>' +
      '<label class="cd-full"><input type="checkbox">Show the full 20 ft setback example</label>' +
      '<p>Measure from the rear swivel of the 11 in flasher to the spoon. Try 30–40 in for this example.' + (gear ? cite(gear) : "") +
      ' The double slash shortens the setback from the clip. The separate 18 in tether connects the release to the weight. The green snubber sits between cable and weight.</p>' +
      '<p><a href="https://scotty.com/product/1170-power-grip-plus/" target="_blank" rel="noopener noreferrer">Scotty 1170 release ↗</a> · ' +
      '<a href="https://seattlefishingco.com/blogs/rigging-how-to-gear-guide/flasher-spoon-setup-trolling-for-chinook-and-coho-salmon" target="_blank" rel="noopener noreferrer">Flasher and spoon setup ↗</a></p></details>' +
      '<details class="st-coho-compare"><summary>Compare all ' + g.depth.length + ' examples</summary><p>Guide values include reported settings at West Point and Sekiu. Actual lure depth varies with current, line angle and lure action.</p>' + comparison + '</details></div>';
  }
  function bindCoho(host,list) {
    var find = function(s){ return host.querySelector(s); };
    var canvas=find("canvas"), picker=find("select"), resources={}, ready=false, failed=false;
    function paintRig() {
      var i=picker.selectedIndex, rec=list[i], setting=rec.source===11 || rec.source===13;
      var leader=Number(find("input[type=range]").value), full=find("input[type=checkbox]").checked;
      var txt=rangeText(rec).replace("-", "–");
      var kind=setting?"reported setting":"below surface";
      var supplement=setting ? " Lure depth was not measured." : rec.label === "Ocean" ? " Search shallower too, especially around surface bait." : rec.label === "Later morning" ? " Treat the clock as a rough guide. Follow bait even when it is deep early." : "";
      find(".st-coho-range").textContent=txt;
      find(".cd-kind").textContent=kind;
      find(".cd-note").innerHTML="<b>"+esc(rec.label)+"</b> · "+esc(rec.text)+cite(rec)+esc(supplement);
      canvas.setAttribute("aria-label","Coho · "+rec.label+", "+txt+" "+kind+". Illustration with a release clip, 11 inch flasher, "+leader+" inch leader and spoon. Separate cable to snubber and ball.");
      find("output").textContent=leader+" in";
      if(ready && !failed)renderChart(canvas,i,leader,full);
    }
    function fallback() {
      failed=true;
      find(".cd-window").hidden=true;
      find(".cd-zoom").hidden=true;
      find(".st-coho-gear").hidden=true;
      find(".st-coho-compare").open=true;
    }
    host.addEventListener("click",function(e){
      var btn=e.target.closest("[data-coho-step]");
      if(btn){
        picker.selectedIndex=(picker.selectedIndex+Number(btn.dataset.cohoStep)+list.length)%list.length;
        paintRig();
      }
      if(e.target.closest(".cd-zoom")){
        var on=find(".cd-window").classList.toggle("large");
        find(".cd-zoom").setAttribute("aria-pressed",String(on));
        find(".cd-zoom").textContent=on?"Fit":"Enlarge";
        find(".cd-window").scrollLeft=0;
      }
    });
    host.addEventListener("input",paintRig);
    paintRig();
    Promise.all(["water","terminal","detail"].map(function(name) {
      var art=new Image();
      resources[name]=art;
      art.src="./assets/depth/coho-"+name+".webp";
      return art.decode();
    })).then(function(){ready=true;paintRig();}).catch(fallback);
    function renderChart(canvas,ix=1,leader=36,full=false){
    const d=list[ix], range=d.min_ft===d.max_ft?d.min_ft+' ft':d.min_ft+'–'+d.max_ft+' ft';
    const setting=d.source===11||d.source===13;
    const c=canvas.getContext('2d'), w=1672,h=1276;c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    const ink='#f4faf7',dim='#afcbd5',aqua='#77ede2',gold='#ffda70';
    function stroke(pts,tint,size=1,ds=[]){c.beginPath();for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);c.setLineDash(ds);c.strokeStyle=tint;c.lineWidth=size;c.stroke();c.setLineDash([])}
    function txt(text,x,y,size=22,color=ink,weight=600,align='left',font='Arial'){c.font=weight+' '+size+'px '+font;c.textAlign=align;c.fillStyle=color;c.fillText(text,x,y)}
    function rect(x,y,ww,hh,fill,r=0){c.fillStyle=fill;c.beginPath();c.roundRect(x,y,ww,hh,r);c.fill()}
    function sprite(id,x,y,sx,sy,b,k){
    let [l,t,ww,hh]=b;c.drawImage(resources[id],l,t,ww,hh,x+(l-sx)*k,y+(t-sy)*k,ww*k,hh*k)}
    function cable(x,y,ex,ey,color,width){stroke([x,y,ex,ey],'rgba(0,13,21,.52)',width+2);stroke([x,y,ex,ey],color,width)}
    function fishGear(front,y,k,fish){
     const f=11*k/795, spoon=3.5*k/557,rear=front-922*f,eye=rear-leader*k;
     cable(eye,y,rear,y,'#e3f5ed',2.2);
     sprite('detail',front,y,2131,230,[1184,60,980,275],f);
     sprite('detail',eye,y,2034,546,[1231,458,845,165],spoon);
     if(fish)sprite('detail',eye-6.65*k,y,1203,415,[5,122,1204,496],Math.min(26*k/1185,(y-281)/293));
     return [eye,rear]
    }
    function hardware(cx,y,k){
     // A release and clear mono tether are separate from the snubber.
     const rear=cx+3.1*k, snap=rear+18*k, scale=12*k/835;
     stroke([rear,y,snap,y],'#d8e7ee',2);
     sprite('terminal',cx,y,31,1067,[10,1001,241,102],3.1*k/200);
     sprite('terminal',snap,y,532,1063,[517,8,735,1246],scale);
    }
    rect(0,0,w,h,'#061726');c.drawImage(resources.water,0,0,1672,941);
    const yAt=f=>277+6.08*f,lo=yAt(d.min_ft),hi=yAt(d.max_ft),mid=(lo+hi)/2;
    let edge=c.createLinearGradient(1270,0,1672,0);edge.addColorStop(0,'rgba(0,14,30,0)');edge.addColorStop(1,'rgba(0,13,29,.77)');rect(1270,277,404,664,edge);
    if(!setting) {
    let wash=c.createLinearGradient(0,0,1550,0);wash.addColorStop(0,'rgba(40,230,202,.05)');wash.addColorStop(.65,'rgba(40,230,202,.12)');wash.addColorStop(1,'rgba(40,230,202,.27)');rect(0,lo,1530,hi-lo,wash);
    for(let ft=0;ft<=100;ft+=5){let y=yAt(ft);if(ft%20===0){stroke([0,y,1530,y],'#def3f82e',1.4,[6,11]);txt(ft+(ft===0?' ft':''),1640,y+9,27,ink,650,'right')}stroke([ft%20?1519:1506,y,1542,y],'#def2f8aa',ft%20?1.6:2.6)}
    stroke([1530,277,1530,885],'#c5e2eb99',1.2);
    for(const yy of new Set([lo,hi])){stroke([0,yy,1530,yy],'#7bf4e399',1.8);stroke([1500,yy,1532,yy],aqua,4)}
    stroke([1530,lo,1530,hi],aqua,5);
    }
    const size=Math.min(7.8,(mid-282)/15.2),ey=mid-1005*(12*size/835),ex=991-(ey-180)*.215;
    const clip=ex-((1194-532)*12/835+18+3.1)*size;
    const set=full?240:18,k=(clip-32)/(set+11*922/795+40+6.65+26);
    const front=clip-set*k;
    cable(902,131,clip,mid,gold,2.3);cable(991,180,ex,ey,'#e7f6fd',3.2);
    if(full)cable(clip,mid,front,mid,gold,2.2);
    else{const x=(clip+front)/2;cable(clip,mid,x+14,mid,gold,2.2);cable(x-14,mid,front,mid,gold,2.2);for(let q of [-7,7])stroke([x+q-6,mid+12,x+q+6,mid-12],gold,3)}
    fishGear(front,mid,k,true);hardware(clip,mid,size);
    const badgeW=range.length>7?235:208,bx=1480-badgeW;
    rect(bx,mid-32,badgeW,64,'rgba(3,31,44,.91)',32);txt(range,bx+badgeW/2,mid+12,35,aqua,720,'center');
    if(!setting)stroke([1480,mid,1532,mid],aqua,2);
    else txt('Reported setting',bx+badgeW/2,mid+70,22,ink,700,'center');
    let shore=c.createLinearGradient(0,748,0,942);shore.addColorStop(0,'rgba(5,23,39,0)');shore.addColorStop(.65,'rgba(5,23,39,.38)');shore.addColorStop(1,'rgba(5,23,39,1)');rect(0,748,1672,194,shore);
    txt('COHO SALMON     /     '+d.label.toUpperCase(),42,842,d.label.length>23?20:23,aqua,700);
    txt(setting?'Reported setting · '+range:range+' below the surface',40,903,52,ink,500,'left','Georgia');
    stroke([42,941,1630,941],'#356170',1.5);
    txt('SPOON & FLASHER',42,988,22,aqua,700);
    txt('3½ in spoon',44,1216,23,ink);txt('11 in flasher',978,1216,23,ink,600,'right');
    let [a,b]=fishGear(971,1121,15.3,false);
    stroke([a,1090,a,1044,b,1044,b,1090],'#a9d1da',1.7);
    rect((a+b)/2-106,1019,212,44,'#061726');txt(leader+' in leader',(a+b)/2,1053,27,gold,650,'center');
    stroke([1043,972,1043,1233],'#355768',1.5);
    txt('DOWNRIGGER',1082,988,22,aqua,700);
    hardware(1085,1192,14.5);
    txt('Green snubber',1084,1053,24,ink);txt('About 12 in',1084,1086,23,dim,500);
    stroke([1287,1046,1447,1046,1491,1059],'#9dcac8',1.4);
    txt('Release clip',1085,1158,22,ink);txt('18 in tether',1266,1232,21,dim,500,'center');
    txt('SALISHTIDES    /    PACIFIC NORTHWEST',43,1255,18,dim);
    txt(full?'20 ft setback example  ·  tackle enlarged':'//  Setback shortened  ·  tackle enlarged',980,1255,18,dim,500,'right');
    }
  }

  function pane(g, tab, spot, width, isFull) {
    if (!g) return '<div class="sp-soon">' + SOON_ICON + '<div><b style="color:var(--text)">' + esc(tab.label) + "</b><br>No verified guide for " + esc(tab.label) + " yet.</div></div>";
    var h = "";
    if (g.one_line) h += '<p class="sp-one">' + esc(g.one_line) + "</p>";
    if (g.also_called && g.also_called.length) h += '<p class="sp-aka">Also called ' + esc(g.also_called.join(", ")) + "</p>";
    var nowMap = nowMarks(), inNowRuns = nowMap && nowMap[tab.id];
    var hasRuns = !!(window.SalishRuns && window.SalishRuns.colors && window.SalishRuns.colors[tab.id]);
    var acts = [];
    if (inNowRuns && inNowRuns.length) {
      acts.push('<button type="button" class="sp-act now" data-sp-act="runs" data-sp-id="' + esc(tab.id) + '" aria-label="Running now: view ' + esc(tab.label) + ' in the run calendar"><span class="sp-ndot" aria-hidden="true"></span>Running now ▸</button>');
    }
    if (isFull) {
      acts.push('<button type="button" class="sp-act pri" data-sp-act="map" data-sp-id="' + esc(tab.id) + '" aria-label="Show ' + esc(tab.label) + ' depth band and places on the map">Show on map ▸</button>');
    }
    if (hasRuns && !(inNowRuns && inNowRuns.length)) {
      acts.push('<button type="button" class="sp-act" data-sp-act="runs" data-sp-id="' + esc(tab.id) + '" aria-label="Open ' + esc(tab.label) + ' run calendar">Run calendar ▸</button>');
    }
    if (window.SalishRigs) {
      acts.push('<button type="button" class="sp-act" data-sp-act="rigs" data-sp-id="' + esc(tab.id) + '" aria-label="Open ' + esc(tab.label) + ' rigs and knots">' + esc(tab.label) + ' rigs ▸</button>');
    }
    if (acts.length) h += '<div class="sp-acts" role="group" aria-label="Quick actions for ' + esc(tab.label) + '">' + acts.join("") + "</div>";
    var here = [], away = [];
    (g.where || []).forEach(function (w) { (matches(w.place, spot) ? here : away).push(w); });
    if (here.length) h += section("At this place", '<ul class="sp-list">' + here.map(function (w) { return whereTile(w, true, tab.id); }).join("") + "</ul>");
    h += speciesRunsHTML(tab.id);
    if (g.depth && g.depth.length) {
      var dSum = depthSummary(tab.id);
      var plottedList = [], qualList = [];
      g.depth.forEach(function (d) { (isNum(d.min_ft) || isNum(d.max_ft) ? plottedList : qualList).push(d); });
      var colN = 0;
      var tags = '<ol class="sp-dtags">' + plottedList.map(function (d) {
        var num = ++colN, r = rangeText(d);
        return '<li><span class="sp-dnum" aria-hidden="true">' + num + '</span>' +
          '<span class="sp-dlab">' + esc(d.label || r) + cite(d) + "</span>" +
          (d.near_bottom ? '<span class="sp-dbot">near bottom</span>' : "") +
          (r ? '<span class="sp-drng">' + esc(r) + "</span>" : "") + "</li>";
      }).concat(qualList.map(function (d) {
        return '<li class="qual"><span class="sp-dnum txt" aria-hidden="true">·</span>' +
          '<span class="sp-dlab">' + esc(d.label || "Depth note") + cite(d) +
          (d.text ? '<span class="sp-dnote">' + esc(d.text) + "</span>" : "") + "</span></li>";
      })).join("") + "</ol>";
      var whyItems = plottedList.filter(function (d) { return d.text; });
      var why = whyItems.length ? '<details class="sp-why"><summary>Why <span class="sp-wcar" aria-hidden="true">▾</span></summary><ul class="sp-list">' + whyItems.map(function (d) {
        var r = rangeText(d);
        return "<li><b>" + esc(d.label || r) + (d.label && r ? ' <span style="color:var(--st-chalk-muted,#94A3B8);font-weight:600">' + esc(r) + "</span>" : "") + ":</b> " + esc(d.text) + cite(d) + "</li>";
      }).join("") + "</ul></details>" : "";
      var comparison = depthChart(g.depth, width) + tags + why;
      var illustrated = tab.id === "coho" && useCohoArt(g.depth);
      h += section(dSum ? "Depth · " + dSum : "Depth", illustrated ? cohoPlate(g, comparison) : comparison);
    }
    h += section("When", simpleList(g.when));
    if (g.methods && g.methods.length) {
      h += section("How", '<ul class="sp-list">' + g.methods.map(function (m) {
        var ts = m.troll_speed_kt;
        return '<li class="sp-tile"><b>' + esc(m.name) + (m.beginner ? '<span class="sp-badge easy">BEGINNER</span>' : "") + "</b>" + esc(m.text) + cite(m) +
          (speedText(ts) ? '<div><span class="sp-speed">' + SPEED_ICON + esc(speedText(ts)) + "</span></div>" : "") +
          '<span class="sp-rig" data-sp="' + esc(tab.id) + '" data-m="' + esc(m.name) + '"></span></li>'; // rigs.js fills in "See the rig" or removes it
      }).join("") + "</ul>");
    }
    if (g.gear && g.gear.length) {
      var T = window.SalishTap;
      h += fold("Gear", '<ul class="sp-list">' + g.gear.map(function (it) {
        var matchedRig = T && T.matchRigByText ? T.matchRigByText(it.item + " " + it.text) : null;
        return "<li><b>" + esc(it.item) + ":</b> " + esc(it.text) + cite(it) +
          (matchedRig ? ' <button type="button" class="tap-link" data-tap-rig="' + esc(matchedRig.id) + '" aria-label="Open ' + esc(matchedRig.name) + ' drawing">' + esc(matchedRig.name) + " ▸</button>" : "") + "</li>";
      }).join("") + "</ul>", g.gear.length);
    }
    if (away.length) h += fold(here.length ? "Other places" : "Where", '<ul class="sp-list">' + away.map(function (w) { return whereTile(w, false, tab.id); }).join("") + "</ul>", away.length, !spot);
    h += section("Tide and current", simpleList(g.tide_current));
    h += fold("How to tell it apart", simpleList(g.id_tips), (g.id_tips || []).length);
    h += fold("Pro tips", simpleList(g.pro_tips), (g.pro_tips || []).length);
    h += section("Rules", '<div class="sp-rules">' + (g.rules_links && g.rules_links.length ? g.rules_links : [{ label: "WDFW sport fishing rules", url: "https://wdfw.wa.gov/fishing/regulations" }]).map(function (l) {
      return '<a href="' + esc(safeURL(l.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
    }).join("") + '</div><p class="sp-note">Planning only — not for navigation. Seasons and limits change; check WDFW rules before every trip.</p>');
    if (g.sources && g.sources.length) {
      var tagOf = window.SalishRecon && window.SalishRecon.sourceTag;
      h += fold("Sources (" + g.sources.length + ")", '<ol class="sp-src">' + g.sources.map(function (s) {
        var tag = tagOf ? tagOf(s) : (s.kind === "forum" ? "Forum" : s.kind);
        return '<li data-n="' + esc(s.n) + '"><span class="n">' + esc(s.n) + '</span><span><a href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || s.url) + " ↗</a>" +
          '<br><span class="meta">' + esc([tag, s.as_of ? "checked " + s.as_of : ""].filter(Boolean).join(" · ")) + "</span></span></li>";
      }).join("") + "</ol>", 0);
    }
    return h;
  }

  var CHECK = '<svg class="ck" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17l9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // cur: the selected tab id, or an array of pressed ids (chip row).
  function tabButtons(tabs, cur, attr, now) {
    return tabs.map(function (t) {
      var inNow = now && now[t.id], on = Array.isArray(cur) ? cur.indexOf(t.id) >= 0 : t.id === cur;
      return '<button type="button" class="sp-tab" ' + attr + '="' + on + '" data-id="' + t.id + '"' + (attr === "aria-selected" ? ' role="tab"' : "") +
        ' style="--c:' + t.color + '"' + (inNow ? ' aria-description="Run in now"' : "") + '><i aria-hidden="true"></i>' + (attr === "aria-pressed" ? CHECK : "") + t.label +
        (inNow ? '<span class="now" aria-hidden="true"></span>' : "") + "</button>";
    }).join("");
  }
  function markSoon(row) {
    if (!(window.SalishFetch && window.SalishFetch.detailsReady()) && !data) return;
    load().then(function (d) { Array.prototype.forEach.call(row.querySelectorAll(".sp-tab[data-id]"), function (b) { var id = b.getAttribute("data-id"); if (id !== "all" && !(d.species || {})[id]) b.classList.add("soon"); }); });
  }

  // Build a tabbed guide inside host. spot = current spot name or "".
  // In cards the tabs are the picked fish only (all fish when nothing is
  // picked); the full-screen guide (opts.all) always shows every fish.
  // Tabs only switch the guide: the map filter is set by the chip row.
  function mount(host, spot, opts) {
    var every = !!(opts && opts.all);
    var sec = document.createElement("section");
    sec.className = "sp";
    sec.setAttribute("aria-label", "How to fish here");
    function tabsFor() { return every || !picks.length ? TABS : TABS.filter(function (t) { return picks.indexOf(t.id) >= 0; }); }
    var tabs = tabsFor(), cur = defaultTab();
    if (!tabs.some(function (t) { return t.id === cur; })) cur = tabs[0].id;
    sec.innerHTML = '<div class="sp-h"><h4>How to fish here</h4><span>' + (tabs.length > 1 ? "Pick a fish" : "Your pick") + "</span></div>" +
      '<div class="sp-tabs" role="tablist" aria-label="Species">' + tabButtons(tabs, cur, "aria-selected", nowMarks()) +
      '</div><div class="sp-pane" role="tabpanel"><p class="sp-note">Loading guide…</p></div>';
    host.appendChild(sec);
    var tabsEl = sec.querySelector(".sp-tabs"), paneEl = sec.querySelector(".sp-pane");

    function paint(id, focusTab) {
      cur = id;
      Array.prototype.forEach.call(tabsEl.children, function (b) {
        var on = b.getAttribute("data-id") === id;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focusTab) b.focus();
        if (on && tabsEl.clientWidth) scrollIntoRow(tabsEl, b);
      });
      if (!data) return;
      if (loadFailed) {
        paneEl.innerHTML = window.SalishState
          ? window.SalishState.box({ kind: "error", title: "Species guide unavailable right now", detail: "Check your connection and try again.", retryLabel: "Retry" })
          : '<p class="sp-note">Species guide unavailable right now.</p>';
        var rb = paneEl.querySelector("[data-st-retry]");
        if (rb) rb.addEventListener("click", function () { paneEl.innerHTML = '<p class="sp-note">Loading guide…</p>'; load().then(function () { paint(cur); }); });
        return;
      }
      paneEl.innerHTML = pane((data.species || {})[id], tabById(id), spot, paneEl.clientWidth, every);
      var cohoHost = paneEl.querySelector(".st-coho-depth");
      if (cohoHost) bindCoho(cohoHost, data.species[id].depth);
      if (window.SalishRigs) window.SalishRigs.linkify(paneEl);
      paneEl.style.animation = "none"; void paneEl.offsetWidth; paneEl.style.animation = "";
    }
    function rebuild() {
      tabs = tabsFor();
      if (!tabs.some(function (t) { return t.id === cur; })) cur = tabs[0].id;
      tabsEl.innerHTML = tabButtons(tabs, cur, "aria-selected", nowMarks());
      sec.querySelector(".sp-h span").textContent = tabs.length > 1 ? "Pick a fish" : "Your pick";
      markSoon(tabsEl);
    }
    // Follow the chip row (picks / a focused fish); unhook once removed.
    var fn = onSelect(function (ids, hint) {
      if (!sec.isConnected) { offSelect(fn); return; }
      var before = cur, list = tabs.map(function (t) { return t.id; }).join();
      rebuild();
      var want = hint && tabs.some(function (t) { return t.id === hint; }) ? hint : cur;
      if (want !== before || tabs.map(function (t) { return t.id; }).join() !== list) paint(want);
    });
    var nf = function () { if (!sec.isConnected) { nowFns = nowFns.filter(function (f) { return f !== nf; }); return; } rebuild(); };
    nowFns.push(nf);
    tabsEl.addEventListener("click", function (e) {
      var b = e.target.closest(".sp-tab");
      if (b) { e.stopPropagation(); paint(b.getAttribute("data-id")); }
    });
    tabsEl.addEventListener("keydown", function (e) {
      var ids = tabs.map(function (t) { return t.id; }), i = ids.indexOf(cur);
      if (e.key === "ArrowRight") { e.preventDefault(); paint(ids[(i + 1) % ids.length], true); }
      if (e.key === "ArrowLeft") { e.preventDefault(); paint(ids[(i + ids.length - 1) % ids.length], true); }
    });
    paneEl.addEventListener("click", function (e) {
      var runBtn = e.target.closest("[data-sp-run]");
      if (runBtn && window.SalishRuns && window.SalishRuns.openRun) {
        e.preventDefault();
        close();
        window.SalishRuns.openRun(runBtn.getAttribute("data-sp-run"));
        return;
      }
      var act = e.target.closest("[data-sp-act]");
      if (act) {
        e.preventDefault();
        var kind = act.getAttribute("data-sp-act"), spId = act.getAttribute("data-sp-id") || cur;
        if (kind === "map") {
          setPicks([spId], null, spId);
          close();
          if (window.SalishTap && window.SalishTap.showBack) {
            window.SalishTap.showBack("Fish guide", function () { focus(spId); open(); });
          }
          return;
        }
        if (kind === "runs" && window.SalishRuns && window.SalishRuns.open) {
          close();
          window.SalishRuns.open(spId);
          return;
        }
        if (kind === "rigs" && window.SalishRigs && window.SalishRigs.open) {
          window.SalishRigs.open({ tab: "salt", species: spId });
          return;
        }
      }
      var a = e.target.closest("a[data-src]");
      if (!a) return;
      e.preventDefault();
      var t = paneEl.querySelector('.sp-src li[data-n="' + a.getAttribute("data-src") + '"]');
      var fd = t && t.closest("details");
      if (fd) fd.open = true;
      if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); if (t.animate) t.animate([{ background: "rgba(95,179,163,.28)" }, { background: "rgba(95,179,163,0)" }], { duration: 1400 }); }
    });
    var onTapReady = function () {
      if (!sec.isConnected) { window.removeEventListener("salish:tap-ready", onTapReady); return; }
      if (data) paint(cur);
    };
    window.addEventListener("salish:tap-ready", onTapReady);
    markSoon(tabsEl);
    loadWhenNeeded().then(function () { paint(cur); });
    paint(cur);
    return sec;
  }

  // ---- public: spot card hook ----
  function render(cardEl) {
    if (!cardEl) return;
    if (window.SalishFetch && window.SalishFetch.needDetails) window.SalishFetch.needDetails();
    var body = cardEl.querySelector(".body");
    if (!body || body.querySelector(".sp")) return;
    var t = cardEl.querySelector(".title h3");
    mount(body, t ? t.textContent : "");
  }

  // ---- public: full-screen guide ----
  var full = null, lastFocus = null;
  function close() {
    if (!full) return;
    var f = full; full = null;
    f.classList.remove("open");
    setTimeout(function () { f.remove(); }, 260);
    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "false");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function open() {
    if (full) return;
    if (window.SalishFetch && window.SalishFetch.needDetails) window.SalishFetch.needDetails();
    lastFocus = document.activeElement;
    full = document.createElement("div");
    full.className = "spf";
    full.setAttribute("role", "dialog");
    full.setAttribute("aria-modal", "true");
    full.setAttribute("aria-label", "Fish guide");
    full.innerHTML = '<div class="spf-in"><div class="spf-top"><div><h2>Fish guide</h2><p>Puget Sound salmon and bottomfish, every tip sourced</p></div>' +
      '<button type="button" class="spf-rigs" aria-label="Rigs and knots"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><path d="M12 14a4 4 0 1 1-4 4"/><path d="M12 3l3 3"/></svg><span>Rigs &amp; knots</span></button>' +
      '<button class="spf-x" aria-label="Close fish guide">×</button></div></div>';
    var inner = full.querySelector(".spf-in");
    mount(inner, "", { all: true });
    full.addEventListener("click", function (e) { if (e.target === full) close(); });
    full.querySelector(".spf-x").addEventListener("click", close);
    full.querySelector(".spf-rigs").addEventListener("click", function () {
      var selTab = inner.querySelector('.sp-tab[aria-selected="true"]');
      var spId = selTab && selTab.getAttribute("data-id");
      if (window.SalishRigs) window.SalishRigs.open(spId ? { tab: "salt", species: spId } : {});
    });
    document.body.appendChild(full);
    if (window.SalishFetch && window.SalishFetch.pinBelow) window.SalishFetch.pinBelow(full.querySelector(".spf-top"), inner, "--spf-top-h"); // the species tabs stick right under the header
    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "true");
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (full) full.classList.add("open"); }); });
    var sel = inner.querySelector('.sp-tab[aria-selected="true"]');
    if (sel) sel.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && full) { e.stopImmediatePropagation(); close(); } }, true);

  // ---- "What are you after?" chip row (multi-select) ----
  function chipRow() {
    if (document.querySelector(".spm")) return;
    var wrap = document.createElement("nav");
    wrap.className = "spm";
    wrap.setAttribute("aria-label", "Show only these fish. Pick one or more; All clears.");
    var head = document.querySelector("#sheet .sheet-head"), sheet = document.getElementById("sheet");
    if (head) head.appendChild(wrap);
    else if (sheet) sheet.insertBefore(wrap, sheet.firstChild);
    else { wrap.classList.add("float"); document.body.appendChild(wrap); }
    var row, moreBtn;
    function build() {
      var now = nowMarks(), tabs = TABS.slice(), left = row ? row.scrollLeft : 0;
      // stable sort: picked fish first, then fish whose run is in now
      var rank = function (t) { return (picks.indexOf(t.id) >= 0 ? 2 : 0) + (now && now[t.id] ? 1 : 0); };
      tabs.sort(function (a, b) { return rank(b) - rank(a); });
      wrap.innerHTML = '<div class="sp-tabs">' +
        '<button type="button" class="sp-tab" aria-pressed="' + !picks.length + '" data-id="all" style="--c:#5FB3A3"><i aria-hidden="true"></i>All</button>' +
        tabButtons(tabs, picks, "aria-pressed", now) + '</div>' +
        '<button type="button" class="spm-more" aria-label="Scroll more species" title="More species" hidden>›</button>';
      row = wrap.querySelector(".sp-tabs");
      moreBtn = wrap.querySelector(".spm-more");
      row.scrollLeft = left;
      markSoon(row);
      row.addEventListener("scroll", paintFade);
      if (moreBtn) {
        moreBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          if (!row) return;
          var step = Math.max(140, Math.round(row.clientWidth * 0.65));
          row.scrollBy({ left: step, behavior: "smooth" });
        });
      }
      paintFade();
      requestAnimationFrame(paintFade);
    }
    function paintFade() {
      if (!row) return;
      var max = row.scrollWidth - row.clientWidth;
      var hasLeft = row.scrollLeft > 4;
      var hasRight = max > 4 && row.scrollLeft < max - 4;
      wrap.classList.toggle("fade-l", hasLeft);
      wrap.classList.toggle("fade-r", hasRight);
      if (moreBtn) moreBtn.hidden = !hasRight;
    }
    function paint() {
      Array.prototype.forEach.call(row.children, function (b) {
        var id = b.getAttribute("data-id");
        b.setAttribute("aria-pressed", String(id === "all" ? !picks.length : picks.indexOf(id) >= 0));
      });
    }
    build();
    onSelect(function () { build(); row.scrollLeft = 0; paintFade(); });
    nowFns.push(build);
    wrap.addEventListener("scroll", paintFade, true);
    window.addEventListener("resize", paintFade);
    window.addEventListener("orientationchange", function () { setTimeout(paintFade, 80); });
    wrap.addEventListener("click", function (e) {
      var b = e.target.closest(".sp-tab");
      if (!b) return;
      e.stopPropagation();
      var id = b.getAttribute("data-id");
      if (id === "all") setPicks([]); else toggle(id);
      paint();
    });
    // runs.js loads its data after this file: rebuild when it says it is ready.
    document.addEventListener("salishruns:ready", build);
    // Time machine: another day can mean other runs in (dots, order).
    if (window.SalishTime) window.SalishTime.onChange(build);
  }

  // Layers panel: "Running now" (in-now dots, run cards, badges).
  function nowToggle() {
    var lp = document.getElementById("layers");
    if (!lp || document.getElementById("spNow")) return;
    var lab = document.createElement("label");
    lab.className = "ly-row";
    lab.innerHTML = '<span class="ly-tx"><b>Running now</b><small>In-season counts</small></span><input type="checkbox" id="spNow" class="ly-sw"' + (showNow ? " checked" : "") + ">";
    var target = lp.querySelector('[data-group="rules"] .ly-list') || lp.querySelector('[data-group="fish"] .ly-list');
    if (target) target.appendChild(lab);
    else lp.appendChild(lab);
    lab.querySelector("input").addEventListener("change", function (e) { setShowNow(e.target.checked); });
  }

  // Apply the remembered picks to the depth layer once both are ready.
  function tuneWhenReady() {
    var tries = 0;
    var run = function () {
      load().then(function () {
        (function go() { if (!picks.length || tuneMap() || ++tries > 40) return; setTimeout(go, 500); })();
        // Tell other layers about remembered picks once the page has loaded.
        if (picks.length) {
          var f = function () { fire(true); };
          if (document.readyState === "complete") setTimeout(f, 0); else addEventListener("load", f);
        }
      });
    };
    if (window.SalishFetch) window.SalishFetch.whenDetails(run);
    else run();
  }

  function wire() {
    var fb = document.getElementById("fishBtn");
    if (fb && !fb._sp) {
      fb._sp = true;
      fb.setAttribute("aria-label", "Fish and species guide");
      fb.setAttribute("title", "Fish & species guide");
      fb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5.5C5.5 4.3 8.6 4.3 12 6c3.4-1.7 6.5-1.7 9-.5v13c-2.5-1.2-5.6-1.2-9 .5-3.4-1.7-6.5-1.7-9-.5z"/><path d="M12 6v13"/></svg><span>Fish guide</span>';
      fb.addEventListener("click", function () { if (full) close(); else open(); });
    }
    chipRow();
    nowToggle();
    tuneWhenReady();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();

  window.SalishSpecies = {
    render: render, open: open, close: close, load: loadWhenNeeded,
    // legacy single-species API: select(id) = only that fish ("all" clears); selected() = first pick or "all"
    select: function (id) { if (id === "all" || tabById(id)) select(id); },
    selected: firstOrAll,
    selectedList: function () { return picks.slice(); },
    setSelected: function (ids) { setPicks(ids); },
    toggle: function (id) { if (id === "all" || tabById(id)) toggle(id); },
    isPicked: isPicked,
    focus: focus,
    showNow: function () { return showNow; },
    setShowNow: setShowNow,
    depthRange: depthRange,
    depthSummary: depthSummary,
    speedText: speedText
  };
})();
