// SalishTides species guides and the "What are you after?" 2-tier Fish drawer rail (RFC #11).
//  - Top bar "Fish" button (#fishBtn): opens the full-screen Fish drawer with a 2-tier rail:
//      Tier 1: Saltwater | Rivers | Lakes (data-driven from ./data/species.json)
//      Tier 2: Multi-select species chips within the active group ("All" clears).
//    Nothing is added to the map surface or the bottom sheet head (DESIGN.md core rule).
//  - Spot card: a "How to fish here" section with tabs for the picked species (or active group).
//  - Shared selection: remembered in localStorage "st-species" as {"group":"saltwater","ids":[...]};
//    older JSON array and single-id string values are still read cleanly as Saltwater.
//    The whole app follows the picks: depth layer (SalishDepth.highlightRanges), spot cards,
//    What's hot (today.js), runs, reports, and window event "salish:species"
//    {detail:{ids:[...], id: first pick or "all", group: "saltwater"|"rivers"|"lakes"}}.
//  - Reads ./data/species.json (built by scripts/build_species.py from data/species/*.json).
//    New river/lake species guides slot into their declared group(s) automatically.
// Self-contained: injects its own styles.
(function () {
  "use strict";
  var DEFAULT_GROUPS = [
    { id: "saltwater", label: "Saltwater", species: ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod", "rockfish"] },
    { id: "rivers", label: "Rivers", species: ["chinook", "coho", "pink", "chum", "sockeye", "steelhead", "cutthroat"] },
    { id: "lakes", label: "Lakes", species: ["sockeye", "chinook", "coho", "rainbow-trout", "cutthroat", "kokanee", "bass", "walleye", "catfish", "tiger-muskie", "perch"] }
  ];
  var DEFAULT_CATALOG = {
    chinook: { label: "Chinook", color: "#8FB8DE" },
    coho: { label: "Coho", color: "#C9D6E3" },
    pink: { label: "Pink", color: "#E9A6B8" },
    chum: { label: "Chum", color: "#B7A6E0" },
    sockeye: { label: "Sockeye", color: "#E0715F" },
    halibut: { label: "Halibut", color: "#D8C08A" },
    lingcod: { label: "Lingcod", color: "#7FC79A" },
    rockfish: { label: "Rockfish", color: "#D99679" },
    steelhead: { label: "Steelhead", color: "#8FB4FF" },
    cutthroat: { label: "Cutthroat", color: "#E5B97A" },
    "rainbow-trout": { label: "Rainbow trout", color: "#5ED6C0" },
    kokanee: { label: "Kokanee", color: "#FF8A4C" },
    bass: { label: "Bass", color: "#4FA36B" },
    walleye: { label: "Walleye", color: "#D9E35A" },
    catfish: { label: "Catfish", color: "#A9B5C2" },
    "tiger-muskie": { label: "Tiger muskie", color: "#C58CFF" },
    perch: { label: "Perch", color: "#FFD23F" }
  };
  var GROUP_ALIAS = { salt: "saltwater", marine: "saltwater", river: "rivers", stream: "rivers", lake: "lakes", freshwater: "lakes" };
  var groups = DEFAULT_GROUPS.map(function (g) { return { id: g.id, label: g.label, species: g.species.slice() }; });
  var catalog = {};
  Object.keys(DEFAULT_CATALOG).forEach(function (k) { catalog[k] = { id: k, label: DEFAULT_CATALOG[k].label, color: DEFAULT_CATALOG[k].color }; });

  var MAX_FT = 300, KEY = "st-species", uid = 0, dataP = null, data = null;
  var GENERIC = { point: 1, pt: 1, head: 1, sound: 1, bay: 1, island: 1, the: 1, of: 1, wa: 1, west: 1, east: 1, north: 1, south: 1, buoy: 1, strait: 1, de: 1, juan: 1, fuca: 1, "c-man": 1, cman: 1, area: 1, new: 1 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https?:\/\//i.test(u || "") ? u : "#"; }
  function normGroupId(raw) {
    var k = String(raw || "").trim().toLowerCase();
    return GROUP_ALIAS[k] || k;
  }
  function groupById(gid) {
    var k = normGroupId(gid);
    for (var i = 0; i < groups.length; i++) if (groups[i].id === k) return groups[i];
    return null;
  }
  function prettyLabel(id) {
    return String(id || "").split("-").map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : ""; }).join(" ");
  }
  function ensureCatalog(id, guide) {
    var k = String(id || "").trim().toLowerCase();
    if (!k) return null;
    if (!catalog[k]) {
      var rawLbl = guide && (guide.short_name || guide.name);
      var lbl = rawLbl ? String(rawLbl).split("(")[0].trim() : prettyLabel(k);
      catalog[k] = { id: k, label: lbl || k, color: (guide && guide.color) || "#9FD3C7" };
    } else if (guide) {
      if (guide.short_name) catalog[k].label = String(guide.short_name).trim();
      if (guide.color) catalog[k].color = String(guide.color).trim();
    }
    return catalog[k];
  }
  function tabById(id) {
    var k = String(id || "").trim().toLowerCase();
    return catalog[k] || null;
  }
  function groupTabs(gid) {
    var g = groupById(gid) || groups[0];
    return (g ? g.species : []).map(function (id) { return tabById(id) || ensureCatalog(id); }).filter(Boolean);
  }
  function allTabs() {
    var seen = {}, out = [];
    groups.forEach(function (g) {
      g.species.forEach(function (id) {
        if (seen[id]) return;
        seen[id] = 1;
        var t = tabById(id) || ensureCatalog(id);
        if (t) out.push(t);
      });
    });
    return out;
  }

  function syncCatalogFromData(d) {
    if (!d || typeof d !== "object") return;
    if (d.catalog && typeof d.catalog === "object") {
      Object.keys(d.catalog).forEach(function (id) {
        var meta = d.catalog[id];
        if (!meta || typeof meta !== "object") return;
        var k = String(id).trim().toLowerCase();
        catalog[k] = {
          id: k,
          label: String(meta.label || (catalog[k] && catalog[k].label) || prettyLabel(k)),
          color: String(meta.color || (catalog[k] && catalog[k].color) || "#9FD3C7")
        };
      });
    }
    if (Array.isArray(d.groups) && d.groups.length) {
      var nextGroups = [];
      d.groups.forEach(function (g) {
        if (!g || !g.id || !Array.isArray(g.species)) return;
        var gid = normGroupId(g.id);
        var list = [];
        g.species.forEach(function (sid) {
          var k = String(sid || "").trim().toLowerCase();
          if (!k || list.indexOf(k) >= 0) return;
          ensureCatalog(k, d.species && d.species[k]);
          list.push(k);
        });
        nextGroups.push({ id: gid, label: String(g.label || prettyLabel(gid)), species: list });
      });
      if (nextGroups.length) groups = nextGroups;
    }
    // Also auto-slot any guide in data.species declaring group/groups/water_type/water_types
    var sp = d.species || {};
    Object.keys(sp).forEach(function (sid) {
      var g = sp[sid], k = String(sid || "").trim().toLowerCase();
      if (!k || !g) return;
      ensureCatalog(k, g);
      var rawG = g.groups || g.water_types;
      if (rawG == null) {
        var one = g.group || g.water_type;
        rawG = one ? [one] : [];
      }
      if (typeof rawG === "string") rawG = [rawG];
      if (!Array.isArray(rawG)) return;
      rawG.forEach(function (rg) {
        var grp = groupById(rg);
        if (grp && grp.species.indexOf(k) < 0) grp.species.push(k);
      });
    });
  }

  var dataReadyFns = [];
  function load() {
    if (!dataP) dataP = fetch("./data/species.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch(function () { return { species: {} }; })
      .then(function (d) {
        data = d;
        syncCatalogFromData(d);
        dataReadyFns.forEach(function (fn) { try { fn(d); } catch (e) { /* ignore */ } });
        return d;
      });
    return dataP;
  }

  // ---- lens-aware runs/waters helpers (Saltwater -> runs.js; Rivers/Lakes -> waters.js) ----
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WATER_SP_MAP = { "rainbow-trout": ["rainbow-trout", "trout"], cutthroat: ["cutthroat", "trout"] };
  function waterKeysFor(id) { return WATER_SP_MAP[id] || [id]; }
  function waterTypeFor(gid) { return gid === "rivers" ? "river" : gid === "lakes" ? "lake" : null; }
  function viewedClock() {
    var ms = window.SalishTime ? window.SalishTime.now() : Date.now();
    if (window.SalishTime && window.SalishTime.pt) return window.SalishTime.pt(ms);
    var p = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" }).split("/");
    return { m: +p[0], d: +p[1], y: +p[2] };
  }
  function guideSupportsGroup(g, gid) {
    if (!g) return false;
    var raw = g.groups || g.water_types;
    if (raw == null) { var one = g.group || g.water_type; raw = one ? [one] : null; }
    if (!raw || (Array.isArray(raw) && !raw.length)) return gid === "saltwater";
    var arr = Array.isArray(raw) ? raw : [raw];
    return arr.some(function (x) { return normGroupId(x) === gid; });
  }
  function runMonthsText(months) {
    var on = {};
    (months || []).forEach(function (x) { if (x && x.m) on[x.m] = true; });
    var ms = Object.keys(on).map(Number).sort(function (a, b) { return a - b; });
    if (!ms.length) return "";
    if (ms.length === 12) return "Year-round";
    var start = ms[0];
    for (var i = 0; i < ms.length; i++) { if (!on[((ms[i] + 10) % 12) + 1]) { start = ms[i]; break; } }
    var end = start;
    while (on[(end % 12) + 1] && ((end % 12) + 1) !== start) end = (end % 12) + 1;
    return MON[start - 1] + (end !== start ? "–" + MON[end - 1] : "");
  }
  function watersForLens(gid, spId) {
    var wt = waterTypeFor(gid), W = window.SalishWaters;
    if (!wt || !W || typeof W.waters !== "function") return [];
    var keys = waterKeysFor(spId), clk = viewedClock(), even = clk.y % 2 === 0;
    var list = (W.waters() || []).filter(function (w) { return w && w.type === wt; });
    var out = [];
    list.forEach(function (w) {
      var runs = (w.runs || []).filter(function (r) { return r && keys.indexOf(String(r.species || "").toLowerCase()) >= 0; });
      if (!runs.length) return;
      var bestNow = 0;
      runs.forEach(function (r) {
        if (r.odd_years_only && even) return;
        (r.months || []).forEach(function (mo) { if (mo && mo.m === clk.m && mo.s > bestNow) bestNow = mo.s; });
      });
      out.push({ w: w, runs: runs, nowStrength: bestNow });
    });
    out.sort(function (a, b) { return (b.nowStrength - a.nowStrength) || String(a.w.name).localeCompare(String(b.w.name)); });
    return out;
  }
  function runsNow(gid) {
    var lens = normGroupId(gid || activeGroup);
    if (lens === "rivers" || lens === "lakes") {
      var wt = waterTypeFor(lens), W = window.SalishWaters, wout = {};
      if (!wt || !W || typeof W.waters !== "function") return null;
      var clk = viewedClock(), even = clk.y % 2 === 0, tabs = groupTabs(lens);
      var allW = (W.waters() || []).filter(function (w) { return w && w.type === wt; });
      tabs.forEach(function (t) {
        var keys = waterKeysFor(t.id), hits = [];
        allW.forEach(function (w) {
          (w.runs || []).forEach(function (r) {
            if (!r || keys.indexOf(String(r.species || "").toLowerCase()) < 0) return;
            if (r.odd_years_only && even) return;
            var active = (r.months || []).some(function (mo) { return mo && mo.m === clk.m && mo.s > 0; });
            if (active) hits.push(w.name);
          });
        });
        if (hits.length) wout[t.id] = hits;
      });
      return wout;
    }
    var R = window.SalishRuns, out = {};
    if (!R || typeof R.activeNow !== "function") return null;
    try {
      var list = R.activeNow(new Date(window.SalishTime ? window.SalishTime.now() : Date.now())) || [];
      list.forEach(function (r) {
        var id = r && String(r.species || "").toLowerCase();
        if (!tabById(id)) return;
        (out[id] = out[id] || []).push(r.name || "");
      });
    } catch (e) { return null; }
    return out;
  }

  // ---- shared selection: {group, ids} remembered in localStorage "st-species" ----
  // Backward compatible with old JSON array ["chinook"] and legacy single-id string "chinook".
  function normPicks(arr) {
    return (Array.isArray(arr) ? arr : [])
      .map(function (id) { return String(id || "").trim().toLowerCase(); })
      .filter(function (id, i, a) { return tabById(id) && a.indexOf(id) === i; });
  }
  function parseSaved(v) {
    if (v == null || v === "" || v === "all") return { group: "saltwater", ids: [] };
    var s = String(v).trim();
    if (s.charAt(0) === "{") {
      try {
        var obj = JSON.parse(s);
        var g = groupById(obj && obj.group) ? normGroupId(obj.group) : "saltwater";
        return { group: g, ids: normPicks(obj && obj.ids) };
      } catch (e) { return { group: "saltwater", ids: [] }; }
    }
    if (s.charAt(0) === "[") {
      try { return { group: "saltwater", ids: normPicks(JSON.parse(s)) }; } catch (e) { return { group: "saltwater", ids: [] }; }
    }
    return { group: "saltwater", ids: normPicks([s]) };
  }
  var initState = (function () { try { return parseSaved(localStorage.getItem(KEY)); } catch (e) { return { group: "saltwater", ids: [] }; } })();
  var activeGroup = initState.group;
  var picks = initState.ids;
  var focusId = null; // a fish to open card tabs on without filtering anything (What's hot cards)
  var NOW_KEY = "st-innow";
  var showNow = (function () { try { return localStorage.getItem(NOW_KEY) !== "0"; } catch (e) { return true; } })();
  var listeners = [];

  function firstOrAll() { return picks.length ? picks[0] : "all"; }
  function isPicked(id) { return !picks.length || picks.indexOf(String(id || "").toLowerCase()) >= 0; }
  function saveState() {
    try { localStorage.setItem(KEY, JSON.stringify({ group: activeGroup, ids: picks })); } catch (e) { /* private mode */ }
  }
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
  function tuneMap() {
    var D = window.SalishDepth;
    if (!D) return false;
    var ids = picks.length ? picks : focusId ? [focusId] : [];
    var rs = ids.map(depthRange).filter(Boolean);
    try {
      if (rs.length && D.highlightRanges) D.highlightRanges(rs);
      else if (rs.length && D.highlight) D.highlight(rs[0][0], rs[0][1]);
      else if (D.clear) D.clear();
    } catch (e) { return false; }
    return true;
  }
  function paintFishBtn() {
    var fb = document.getElementById("fishBtn");
    if (!fb) return;
    var dot = fb.querySelector(".sp-dot");
    if (picks.length) {
      if (!dot) {
        dot = document.createElement("b");
        dot.className = "sp-dot";
        dot.setAttribute("aria-hidden", "true");
        fb.appendChild(dot);
      }
      dot.textContent = String(picks.length);
      fb.setAttribute("aria-label", "Fish guide (" + picks.length + " selected)");
    } else {
      if (dot) dot.remove();
      fb.setAttribute("aria-label", "Fish guide");
    }
  }
  function fire(initial) {
    try {
      window.dispatchEvent(new CustomEvent("salish:species", {
        detail: { ids: picks.slice(), id: firstOrAll(), group: activeGroup, initial: !!initial }
      }));
    } catch (e) { /* old browser */ }
  }
  function setPicks(list, from, hint) {
    var next = normPicks(list), changed = next.join() !== picks.join();
    picks = next; focusId = null;
    saveState();
    paintFishBtn();
    tuneMap();
    listeners.forEach(function (fn) { if (fn !== from) fn(picks.slice(), hint || null, activeGroup); });
    if (changed) fire();
  }
  function setGroup(gid, from) {
    var grp = groupById(gid);
    if (!grp) return;
    var changedGroup = grp.id !== activeGroup;
    activeGroup = grp.id;
    // Keep picks that exist in the new group; clear ones that don't so no hidden filter remains active
    var kept = picks.filter(function (id) { return grp.species.indexOf(id) >= 0; });
    var changedPicks = kept.join() !== picks.join();
    picks = kept;
    if (focusId && grp.species.indexOf(focusId) < 0) focusId = null;
    saveState();
    paintFishBtn();
    tuneMap();
    listeners.forEach(function (fn) { if (fn !== from) fn(picks.slice(), null, activeGroup); });
    if (changedGroup || changedPicks) fire();
  }
  function select(id, from) { setPicks(!id || id === "all" ? [] : [id], from, id); }
  function toggle(id, from) {
    if (!id || id === "all") return setPicks([], from);
    var k = String(id).trim().toLowerCase();
    if (!tabById(k)) return;
    var n = picks.slice(), i = n.indexOf(k);
    if (i >= 0) n.splice(i, 1); else n.push(k);
    setPicks(n, from, i >= 0 ? null : k);
  }
  function focus(id) {
    var k = String(id || "").trim().toLowerCase();
    if (!tabById(k)) return;
    if (picks.length) {
      if (picks.indexOf(k) >= 0) listeners.forEach(function (fn) { fn(picks.slice(), k, activeGroup); });
      return;
    }
    focusId = k;
    tuneMap();
    listeners.forEach(function (fn) { fn(picks.slice(), k, activeGroup); });
  }
  function onSelect(fn) { listeners.push(fn); return fn; }
  function offSelect(fn) { listeners = listeners.filter(function (f) { return f !== fn; }); }
  function defaultTab(gid) {
    var list = groupTabs(gid || activeGroup);
    if (picks.length && list.some(function (t) { return t.id === picks[0]; })) return picks[0];
    if (focusId && list.some(function (t) { return t.id === focusId; })) return focusId;
    var now = runsNow();
    if (now) for (var i = 0; i < list.length; i++) if (now[list[i].id]) return list[i].id;
    return list.length ? list[0].id : "chinook";
  }
  function nowMarks(gid) { return showNow ? runsNow(gid) : null; }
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

  // ---- styles (all text >= 12px, all touch targets >= 44px) ----
  var css = [
    ".sp-dot{position:absolute;top:2px;right:2px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:var(--teal);color:#0F141A;font:800 12px/18px Inter,system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #11171E}",
    ".sp{margin:18px -16px 0;padding:16px 16px 4px;border-top:1px solid rgba(255,255,255,.08)}",
    ".sp-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 10px}",
    ".sp-h h4{margin:0;font-size:18px;font-weight:700;letter-spacing:-.01em}",
    ".sp-h span{font-size:12px;color:var(--muted)}",
    ".sp-tabs{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x proximity;padding:4px;margin:0 -4px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch;",
    "  border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}",
    ".sp-tabs::-webkit-scrollbar{display:none}",
    ".sp-tab{position:relative;flex:0 0 auto;scroll-snap-align:start;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:44px;height:44px;padding:0 16px;border-radius:999px;border:1px solid transparent;",
    "  background:transparent;color:var(--muted);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .2s,color .2s,border-color .2s,box-shadow .2s}",
    ".sp-tab:hover{color:var(--text);background:rgba(255,255,255,.06)}",
    ".sp-tab:focus-visible{outline:2px solid var(--teal);outline-offset:1px}",
    ".sp-tab i{width:8px;height:8px;border-radius:50%;background:var(--c);box-shadow:0 0 8px var(--c);opacity:.78}",
    ".sp-tab .ck{display:none;width:13px;height:13px;margin-left:-2px}",
    ".sp-tab[aria-pressed=true]:not([data-id=all]) .ck{display:block}",
    ".sp-tab[aria-pressed=true]:not([data-id=all]) i{display:none}",
    ".sp-tab[aria-selected=true],.sp-tab[aria-pressed=true]{color:#fff;background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.06));border-color:rgba(255,255,255,.2);",
    "  box-shadow:0 4px 14px rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.18)}",
    ".sp-tab[aria-pressed=true]:not([data-id=all]){background:color-mix(in srgb,var(--c) 24%,#141B23);border-color:color-mix(in srgb,var(--c) 75%,transparent)}",
    ".sp-tab[data-id=all][aria-pressed=true]{background:rgba(95,179,163,.2);border-color:rgba(95,179,163,.72)}",
    ".sp-tab.viewing:not([aria-pressed=true]){border-color:rgba(255,255,255,.28);color:var(--text)}",
    ".sp-tab[aria-selected=true] i,.sp-tab[aria-pressed=true] i{opacity:1}",
    ".sp-tab.soon{opacity:.7}",
    ".sp-tab .now{position:absolute;top:6px;right:6px;width:7px;height:7px;border-radius:50%;background:#7FE0B0;box-shadow:0 0 0 2px rgba(15,20,26,.9),0 0 8px #7FE0B0;animation:spnow 2.4s ease-in-out infinite}",
    "@keyframes spnow{50%{box-shadow:0 0 0 2px rgba(15,20,26,.9),0 0 14px #7FE0B0}}",
    ".sp-pane{animation:spfade .28s ease both}",
    "@keyframes spfade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
    ".sp-one{font-size:16px;font-weight:600;margin:2px 0 4px}",
    ".sp-aka{font-size:13px;color:var(--muted);margin:0 0 8px}",
    ".sp-sec{margin:16px 0 0}",
    ".sp-sec>h5{margin:0 0 8px;font:700 12px/1.2 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".sp-fold{border-top:1px solid rgba(255,255,255,.06);padding-top:4px}",
    ".sp-fold>summary{list-style:none;display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}",
    ".sp-fold>summary::-webkit-details-marker{display:none}",
    ".sp-fold>summary h5{margin:0;font:700 12px/1.2 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".sp-fold>summary span{font:700 12px/1 Inter,system-ui,sans-serif;padding:4px 8px;border-radius:999px;background:rgba(255,255,255,.08);color:var(--muted)}",
    ".sp-fold>summary::after{content:'';margin-left:auto;width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);transition:transform .2s}",
    ".sp-fold[open]>summary::after{transform:rotate(-135deg)}",
    ".sp-fold[open]>summary{margin-bottom:6px}",
    ".sp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}",
    ".sp-list li{font-size:14px;line-height:1.45}",
    ".sp-tile{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07)}",
    ".sp-tile b{display:block;font-size:15px;margin-bottom:2px}",
    ".sp-tile.here{border-color:rgba(95,179,163,.6);background:linear-gradient(135deg,rgba(95,179,163,.2),rgba(95,179,163,.05));box-shadow:0 0 0 1px rgba(95,179,163,.2),0 6px 20px rgba(95,179,163,.12)}",
    ".sp-badge{display:inline-block;margin-left:6px;padding:3px 8px;border-radius:999px;font:700 12px/1 Inter,system-ui,sans-serif;letter-spacing:.05em;vertical-align:1px;background:rgba(255,255,255,.1);color:var(--muted)}",
    ".sp-badge.here{background:var(--teal);color:#0F141A}",
    ".sp-badge.easy{background:rgba(127,199,154,.2);color:#9FE0B6}",
    ".sp-speed{display:inline-flex;align-items:center;gap:6px;margin-top:6px;padding:5px 10px;border-radius:999px;background:rgba(79,163,224,.15);color:#A9D3F2;font:600 12px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}",
    ".sp-speed svg{width:14px;height:14px}",
    ".sp sup a,.sp-src a{color:var(--teal);text-decoration:none}",
    ".sp sup{font-size:12px;margin-left:2px;font-weight:700}",
    ".sp-depth{display:block;width:100%;height:auto;margin:4px 0 0}",
    ".sp-depth text{font:600 12px/1 Inter,system-ui,sans-serif;fill:#AEB9C5}",
    ".sp-depth .lab{fill:#E8EDF2;font-size:12px}",
    ".sp-depth .rng{fill:#AEB9C5;font-size:12px;font-variant-numeric:tabular-nums}",
    ".sp-src{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:13px}",
    ".sp-src li{display:flex;gap:8px;border-radius:10px;align-items:flex-start}",
    ".sp-src .n{flex:0 0 24px;height:24px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.08);font:700 12px/1 Inter,system-ui,sans-serif;color:var(--text)}",
    ".sp-src .meta{color:var(--muted);font-size:12px}",
    ".sp-soon{display:flex;gap:12px;align-items:center;padding:18px 16px;border-radius:16px;border:1px dashed rgba(255,255,255,.16);background:rgba(255,255,255,.03);color:var(--muted);font-size:14px;line-height:1.45}",
    ".sp-soon svg{flex:0 0 28px;height:28px;opacity:.8}",
    ".sp-rules{display:flex;flex-wrap:wrap;gap:8px}",
    ".sp-rules a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(95,179,163,.45);color:var(--teal);font-size:13px;font-weight:600;text-decoration:none}",
    ".sp-note{font-size:12px;color:var(--muted);margin:8px 0 0}",
    // Fish drawer + 2-tier rail (Tier 1: Saltwater/Rivers/Lakes, Tier 2: wrapped multi-select species)
    ".spf{position:fixed;inset:0;z-index:30;display:flex;align-items:flex-end;justify-content:center;background:rgba(6,10,14,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .25s}",
    ".spf.open{opacity:1}",
    ".spf-in{position:relative;width:100%;max-width:720px;height:auto;max-height:92dvh;overflow:auto;border-radius:20px 20px 0 0;background:rgba(20,27,35,.96);backdrop-filter:blur(22px) saturate(1.3);-webkit-backdrop-filter:blur(22px) saturate(1.3);",
    "  border-top:1px solid rgba(255,255,255,.1);border-left:1px solid rgba(255,255,255,.06);border-right:1px solid rgba(255,255,255,.06);box-shadow:0 -16px 48px rgba(0,0,0,.45);transform:translateY(24px);transition:transform .32s cubic-bezier(.2,.8,.2,1)}",
    ".spf.open .spf-in{transform:none}",
    ".spf-sticky{position:sticky;top:0;z-index:2;background:rgba(20,27,35,.97);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.08);border-radius:20px 20px 0 0}",
    ".spf-top{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px 10px}",
    ".spf-top h2{margin:0;font-size:21px;font-weight:750;letter-spacing:-.02em}",
    ".spf-top p{margin:2px 0 0;font-size:13px;color:var(--muted)}",
    ".spf-acts{display:flex;align-items:center;gap:8px;flex:0 0 auto}",
    ".spf-rigs{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:var(--text);font:600 13px/1 Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}",
    ".spf-rigs:hover{background:rgba(255,255,255,.12)}",
    ".spf-rigs:focus-visible,.spf-x:focus-visible,.spg-btn:focus-visible,.sp-clear:focus-visible,.sp-wbtn:focus-visible,.sp-swbtn:focus-visible,.sp-more:focus-visible{outline:2px solid var(--teal);outline-offset:2px}",
    ".spf-rigs svg{width:17px;height:17px}",
    ".spf-x{flex:0 0 44px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff;font-size:24px;line-height:1;cursor:pointer}",
    ".spf-rail{padding:10px 16px 12px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid rgba(255,255,255,.08)}",
    ".spg-rail{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:999px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09)}",
    ".spg-btn{min-height:44px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:var(--muted);font:650 14px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .18s,color .18s}",
    ".spg-btn:hover{color:var(--text);background:rgba(255,255,255,.06)}",
    ".spg-btn[aria-selected=true]{background:rgba(95,179,163,.22);color:#fff;box-shadow:inset 0 0 0 1px rgba(95,179,163,.65)}",
    ".spf-rail .sp-tabs{display:flex;flex-wrap:wrap;align-items:center;overflow-x:visible;margin:0;padding:6px;gap:6px;border-radius:16px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);box-shadow:none}",
    ".spf-rail .sp-tab{padding:0 13px}",
    ".spf-status{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;font-size:13px;color:var(--muted)}",
    ".spf-status strong{color:var(--text);font-weight:650}",
    ".sp-clear{flex:0 0 auto;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(95,179,163,.45);background:rgba(95,179,163,.12);color:#9FD3C7;font:600 13px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".sp-clear:hover{background:rgba(95,179,163,.22)}",
    ".sp-wlist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}",
    ".sp-wbtn{width:100%;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);color:var(--text);text-align:left;font-family:inherit;cursor:pointer;transition:background .15s,border-color .15s}",
    ".sp-wbtn:hover{background:rgba(255,255,255,.09);border-color:rgba(255,255,255,.18)}",
    ".sp-wbtn.innow{border-color:rgba(127,224,176,.45);background:rgba(95,179,163,.09)}",
    ".sp-wmeta{min-width:0;flex:1 1 auto}",
    ".sp-wmeta b{display:block;font-size:15px;line-height:1.25}",
    ".sp-wmeta small{display:block;margin-top:2px;font-size:12px;color:var(--muted);line-height:1.35}",
    ".sp-wtag{flex:0 0 auto;padding:4px 9px;border-radius:999px;font:700 12px/1 Inter,system-ui,sans-serif;background:rgba(127,224,176,.18);color:#9FE0B6}",
    ".sp-wchev{flex:0 0 auto;font-size:18px;color:var(--muted);line-height:1}",
    ".sp-wfoot{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}",
    ".sp-more,.sp-swbtn{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:var(--text);font:600 13px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".sp-swbtn{border-color:rgba(95,179,163,.45);background:rgba(95,179,163,.1);color:#9FD3C7}",
    ".sp-more:hover,.sp-swbtn:hover{background:rgba(255,255,255,.12)}",
    ".spf .sp{margin:0;border:0;padding:12px 16px calc(env(safe-area-inset-bottom) + 20px)}",
    ".spf .sp-h,.spf .sp>.sp-tabs{display:none}",
    "@media (min-width:900px){.spf{align-items:center;padding:28px 0}.spf-in{max-height:88vh;border-radius:20px;border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 80px rgba(0,0,0,.5)}}",
    "@media (prefers-reduced-motion:reduce){.sp-pane,.spf,.spf-in,.sp-tab .now{animation:none;transition:none}}"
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
  function section(title, inner) { return inner ? '<div class="sp-sec"><h5>' + esc(title) + "</h5>" + inner + "</div>" : ""; }
  function fold(title, inner, count, open) {
    return inner ? '<details class="sp-sec sp-fold"' + (open ? " open" : "") + '><summary><h5>' + esc(title) + "</h5>" + (count ? "<span>" + count + "</span>" : "") + "</summary>" + inner + "</details>" : "";
  }
  function whereTile(w, here) {
    return '<li class="sp-tile' + (here ? " here" : "") + '"><b>' + esc(w.place) +
      (here ? '<span class="sp-badge here">THIS SPOT</span>' : "") + (w.marine_area ? '<span class="sp-badge">MA ' + esc(w.marine_area) + "</span>" : "") + "</b>" +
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

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function rangeText(b) {
    var lo = isNum(b.min_ft), hi = isNum(b.max_ft);
    return lo && hi ? (b.min_ft === b.max_ft ? b.min_ft + " ft" : b.min_ft + "–" + b.max_ft + " ft") : lo ? b.min_ft + "+ ft" : hi ? "to " + b.max_ft + " ft" : "";
  }
  function depthChart(all, color, width) {
    var bands = all.filter(function (b) { return isNum(b.min_ft) || isNum(b.max_ft); }).map(function (b) {
      return { label: b.label, near_bottom: b.near_bottom, min_ft: isNum(b.min_ft) ? b.min_ft : 0, open_top: !isNum(b.min_ft), max_ft: isNum(b.max_ft) ? b.max_ft : MAX_FT + 1, txt: rangeText(b) };
    });
    if (!bands.length) return "";
    var id = "spd" + (++uid), W = Math.round(Math.max(300, Math.min(width || 340, 720))), L = 8, R = 8, top = 24, lane = 38, H = top + bands.length * lane + 6;
    var x = function (ft) { return L + Math.min(ft, MAX_FT) / MAX_FT * (W - L - R); };
    var grid = "", tickStep = W < 380 ? 100 : 50;
    for (var f = 0; f <= MAX_FT; f += 50) {
      var gx = x(f).toFixed(1);
      grid += '<line x1="' + gx + '" x2="' + gx + '" y1="' + (top - 4) + '" y2="' + (H - 4) + '" stroke="rgba(255,255,255,' + (f % 100 ? ".05" : ".1") + ')"/>';
      if (f % tickStep === 0) {
        grid += '<text x="' + gx + '" y="14" text-anchor="' + (f === 0 ? "start" : f === MAX_FT ? "end" : "middle") + '">' + (f === 0 ? "Surface" : f + (f === MAX_FT ? " ft" : "")) + "</text>";
      }
    }
    var rows = bands.map(function (b, i) {
      var y = top + i * lane, x0 = x(b.min_ft), x1 = Math.max(x(b.max_ft), x0 + 6), deep = b.max_ft > MAX_FT;
      var rng = b.txt + (b.near_bottom ? " · near bottom" : "");
      var room = Math.floor((W - L - R - rng.length * 6.8 - 14) / 7.2), name = String(b.label || "");
      var shown = name.length > room ? name.slice(0, Math.max(4, room - 1)) + "…" : name;
      return '<rect x="' + L + '" y="' + (y + 17) + '" width="' + (W - L - R) + '" height="10" rx="5" fill="rgba(255,255,255,.04)"/>' +
        '<rect x="' + x0.toFixed(1) + '" y="' + (y + 17) + '" width="' + (x1 - x0).toFixed(1) + '" height="10" rx="5" fill="url(#' + id + (b.open_top ? "o" : "") + ')"/>' +
        (b.near_bottom ? '<rect x="' + (x1 - 3).toFixed(1) + '" y="' + (y + 15) + '" width="3" height="14" rx="1.5" fill="#fff"/>' : "") +
        (deep ? '<path d="M' + (W - R - 2) + " " + (y + 18) + 'l5 4-5 4z" fill="' + color + '"/>' : "") +
        '<text x="' + L + '" y="' + (y + 11) + '" class="lab">' + (shown !== name ? "<title>" + esc(name) + "</title>" : "") + esc(shown) + "</text>" +
        '<text x="' + (W - R) + '" y="' + (y + 11) + '" class="rng" text-anchor="end">' + esc(rng) + "</text>";
    }).join("");
    return '<svg class="sp-depth" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Depth ranges, surface to 300 feet: ' +
      esc(bands.map(function (b) { return (b.label ? b.label + " " : "") + b.txt; }).join("; ")) + '">' +
      '<defs><linearGradient id="' + id + '" x1="0" x2="1"><stop offset="0" stop-color="' + color + '" stop-opacity=".55"/><stop offset="1" stop-color="' + color + '"/></linearGradient>' +
      '<linearGradient id="' + id + 'o" x1="0" x2="1"><stop offset="0" stop-color="' + color + '" stop-opacity="0"/><stop offset="1" stop-color="' + color + '"/></linearGradient></defs>' +
      grid + rows + "</svg>";
  }

  var SPEED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/></svg>';
  var SOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12c3-4 7-6 11-6 3.5 0 6 2.5 7 6-1 3.5-3.5 6-7 6-4 0-8-2-11-6z"/><path d="M3 12 1 8M3 12l-2 4"/><circle cx="16" cy="11" r=".9" fill="currentColor"/></svg>';

  function pane(g, tab, spot, width) {
    if (!g) return '<div class="sp-soon">' + SOON_ICON + '<div><b style="color:var(--text)">' + esc(tab ? tab.label : "Species") + "</b><br>Guide coming soon — the team is verifying sources.</div></div>";
    var h = "";
    if (g.one_line) h += '<p class="sp-one">' + esc(g.one_line) + "</p>";
    if (g.also_called && g.also_called.length) h += '<p class="sp-aka">Also called ' + esc(g.also_called.join(", ")) + "</p>";
    var here = [], away = [];
    (g.where || []).forEach(function (w) { (matches(w.place, spot) ? here : away).push(w); });
    if (here.length) h += section("At this spot", '<ul class="sp-list">' + here.map(function (w) { return whereTile(w, true); }).join("") + "</ul>");
    if (g.depth && g.depth.length) {
      h += section("Depth", depthChart(g.depth, tab.color, width) +
        '<ul class="sp-list" style="margin-top:8px">' + g.depth.filter(function (d) { return d.text; }).map(function (d) {
          var r = rangeText(d);
          return "<li><b>" + esc(d.label || r) + (d.label && r ? ' <span style="color:var(--muted);font-weight:600">' + esc(r) + "</span>" : "") + ":</b> " + esc(d.text) + cite(d) + "</li>";
        }).join("") + "</ul>");
    }
    h += section("When", simpleList(g.when));
    if (g.methods && g.methods.length) {
      h += section("How", '<ul class="sp-list">' + g.methods.map(function (m) {
        var ts = m.troll_speed_kt;
        return '<li class="sp-tile"><b>' + esc(m.name) + (m.beginner ? '<span class="sp-badge easy">BEGINNER</span>' : "") + "</b>" + esc(m.text) + cite(m) +
          (ts && ts.length === 2 ? '<div><span class="sp-speed">' + SPEED_ICON + "Troll " + Number(ts[0]).toFixed(1) + "–" + Number(ts[1]).toFixed(1) + " kt</span></div>" : "") +
          '<span class="sp-rig" data-sp="' + esc(tab.id) + '" data-m="' + esc(m.name) + '"></span></li>';
      }).join("") + "</ul>");
    }
    if (g.gear && g.gear.length) {
      h += fold("Gear", '<ul class="sp-list">' + g.gear.map(function (it) { return "<li><b>" + esc(it.item) + ":</b> " + esc(it.text) + cite(it) + "</li>"; }).join("") + "</ul>", g.gear.length);
    }
    if (away.length) h += fold(here.length ? "Other spots" : "Where", '<ul class="sp-list">' + away.map(function (w) { return whereTile(w, false); }).join("") + "</ul>", away.length, !spot);
    h += section("Tide and current", simpleList(g.tide_current));
    h += fold("How to tell it apart", simpleList(g.id_tips), (g.id_tips || []).length);
    h += fold("Pro tips", simpleList(g.pro_tips), (g.pro_tips || []).length);
    h += section("Rules", '<div class="sp-rules">' + (g.rules_links && g.rules_links.length ? g.rules_links : [{ label: "WDFW sport fishing rules", url: "https://wdfw.wa.gov/fishing/regulations" }]).map(function (l) {
      return '<a href="' + esc(safeURL(l.url)) + '" target="_blank" rel="noopener">' + esc(l.label) + " ↗</a>";
    }).join("") + '</div><p class="sp-note">Seasons and limits change. Check the current WDFW rules before every trip.</p>');
    if (g.sources && g.sources.length) {
      h += fold("Sources", '<ol class="sp-src">' + g.sources.map(function (s) {
        return '<li data-n="' + esc(s.n) + '"><span class="n">' + esc(s.n) + '</span><span><a href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener">' + esc(s.title || s.url) + "</a>" +
          '<br><span class="meta">' + esc([s.kind === "forum" ? "angler consensus (forum)" : s.kind, s.as_of ? "checked " + s.as_of : ""].filter(Boolean).join(" · ")) + "</span></span></li>";
      }).join("") + "</ol>", g.sources.length);
    }
    return h;
  }

  var CHECK = '<svg class="ck" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 10 17l9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function tabButtons(tabs, cur, attr, now, viewingId) {
    return tabs.map(function (t) {
      var inNow = now && now[t.id], on = Array.isArray(cur) ? cur.indexOf(t.id) >= 0 : t.id === cur;
      var cls = "sp-tab" + (viewingId && t.id === viewingId ? " viewing" : "");
      return '<button type="button" class="' + cls + '" ' + attr + '="' + on + '" data-id="' + esc(t.id) + '"' + (attr === "aria-selected" ? ' role="tab"' : "") +
        ' style="--c:' + esc(t.color) + '"' + (inNow ? ' aria-description="Run in now"' : "") + '><i aria-hidden="true"></i>' + (attr === "aria-pressed" ? CHECK : "") + esc(t.label) +
        (inNow ? '<span class="now" aria-hidden="true"></span>' : "") + "</button>";
    }).join("");
  }
  function markSoon(row, gid) {
    var lens = normGroupId(gid || activeGroup);
    load().then(function (d) {
      if (!row || !row.isConnected) return;
      Array.prototype.forEach.call(row.querySelectorAll(".sp-tab[data-id]"), function (b) {
        var id = b.getAttribute("data-id");
        if (id === "all") return;
        var g = (d.species || {})[id];
        var hasContent = guideSupportsGroup(g, lens) || (lens !== "saltwater" && watersForLens(lens, id).length > 0);
        b.classList.toggle("soon", !hasContent);
      });
    });
  }

  // Render the Rivers or Lakes lens pane from data/waters (never saltwater guide text).
  function lensWatersPane(gid, tab, showAll) {
    var g = data && data.species && data.species[tab.id];
    var noun = gid === "rivers" ? "river" : "lake", nounP = noun + "s";
    var matches = watersForLens(gid, tab.id);
    var inSeasonCount = matches.filter(function (m) { return m.nowStrength > 0; }).length;
    var hasSaltGuide = guideSupportsGroup(g, "saltwater");
    if (!matches.length) {
      return '<div class="sp-soon">' + SOON_ICON + '<div><b style="color:var(--text)">' + esc(tab.label) + " (" + esc(gid === "rivers" ? "Rivers" : "Lakes") + ")</b><br>" +
        "WA " + noun + " runs &amp; guide coming soon — the team is verifying sources.</div></div>" +
        (hasSaltGuide ? '<div class="sp-wfoot"><button type="button" class="sp-swbtn" data-sw-guide="' + esc(tab.id) + '">View Saltwater guide</button></div>' : "");
    }
    var cap = showAll ? matches.length : 8;
    var rows = matches.slice(0, cap).map(function (m) {
      var runSummary = m.runs.map(function (r) {
        var mt = runMonthsText(r.months);
        return r.name + (mt ? " (" + mt + ")" : "") + (r.odd_years_only ? " · odd yrs" : "");
      }).join(" · ");
      return '<li><button type="button" class="sp-wbtn' + (m.nowStrength > 0 ? " innow" : "") + '" data-open-water="' + esc(m.w.id) + '">' +
        '<span class="sp-wmeta"><b>' + esc(m.w.name) + "</b><small>" + esc([m.w.region, runSummary].filter(Boolean).join(" · ")) + "</small></span>" +
        (m.nowStrength > 0 ? '<span class="sp-wtag">In now</span>' : "") +
        '<span class="sp-wchev" aria-hidden="true">›</span></button></li>';
    }).join("");
    var h = '<p class="sp-one">' + esc(tab.label) + " in WA " + nounP + "</p>" +
      '<p class="sp-aka">' + matches.length + " " + (matches.length === 1 ? noun : nounP) + " in app" +
      (inSeasonCount ? " · " + inSeasonCount + " in season now" : "") + " · tap any " + noun + " for its 12-month run calendar and WDFW sources.</p>" +
      '<ul class="sp-wlist">' + rows + "</ul>" +
      '<div class="sp-wfoot">' +
      (!showAll && matches.length > cap ? '<button type="button" class="sp-more" data-show-all="1">Show all ' + matches.length + " " + nounP + "</button>" : "") +
      (hasSaltGuide ? '<button type="button" class="sp-swbtn" data-sw-guide="' + esc(tab.id) + '">View Saltwater guide</button>' : "") +
      "</div>" +
      '<p class="sp-note">Runs and waters from verified WDFW / USGS sources in this app. Check WDFW emergency rules before every trip.</p>';
    return h;
  }

  // Build a tabbed guide inside a spot card (host). In cards, tabs show picked species
  // (or Saltwater/active group species when nothing is picked).
  function mount(host, spot, opts) {
    var every = !!(opts && opts.all);
    var sec = document.createElement("section");
    sec.className = "sp";
    sec.setAttribute("aria-label", "How to fish here");
    function tabsFor() {
      var base = groupTabs(activeGroup);
      if (!base.length) base = allTabs();
      if (every || !picks.length) return base;
      var picked = picks.map(function (id) { return tabById(id); }).filter(Boolean);
      return picked.length ? picked : base;
    }
    var tabs = tabsFor(), cur = defaultTab(activeGroup);
    if (!tabs.some(function (t) { return t.id === cur; })) cur = tabs.length ? tabs[0].id : "chinook";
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
      paneEl.innerHTML = pane((data.species || {})[id], tabById(id), spot, paneEl.clientWidth);
      if (window.SalishRigs) window.SalishRigs.linkify(paneEl);
      paneEl.style.animation = "none"; void paneEl.offsetWidth; paneEl.style.animation = "";
    }
    function rebuild() {
      tabs = tabsFor();
      if (!tabs.some(function (t) { return t.id === cur; })) cur = tabs.length ? tabs[0].id : "chinook";
      tabsEl.innerHTML = tabButtons(tabs, cur, "aria-selected", nowMarks());
      sec.querySelector(".sp-h span").textContent = tabs.length > 1 ? "Pick a fish" : "Your pick";
      markSoon(tabsEl);
    }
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
      var a = e.target.closest("a[data-src]");
      if (!a) return;
      e.preventDefault();
      var t = paneEl.querySelector('.sp-src li[data-n="' + a.getAttribute("data-src") + '"]');
      var fd = t && t.closest("details");
      if (fd) fd.open = true;
      if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); if (t.animate) t.animate([{ background: "rgba(95,179,163,.28)" }, { background: "rgba(95,179,163,0)" }], { duration: 1400 }); }
    });
    markSoon(tabsEl);
    load().then(function () { if (sec.isConnected) { rebuild(); paint(cur); } });
    paint(cur);
    return sec;
  }

  // ---- public: spot card hook ----
  function render(cardEl) {
    if (!cardEl) return;
    var body = cardEl.querySelector(".body");
    if (!body || body.querySelector(".sp")) return;
    var t = cardEl.querySelector(".title h3");
    mount(body, t ? t.textContent : "");
  }

  // ---- public: full-screen Fish drawer with 2-tier rail (Saltwater/Rivers/Lakes -> Species) ----
  var full = null, lastFocus = null, drawerCleanup = null;
  function close() {
    if (!full) return;
    var f = full; full = null;
    if (drawerCleanup) { drawerCleanup(); drawerCleanup = null; }
    f.classList.remove("open");
    setTimeout(function () { f.remove(); }, 260);
    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "false");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function open() {
    if (full) return;
    lastFocus = document.activeElement;
    full = document.createElement("div");
    full.className = "spf";
    full.setAttribute("role", "dialog");
    full.setAttribute("aria-modal", "true");
    full.setAttribute("aria-label", "Fish guide and filter");
    full.innerHTML =
      '<div class="spf-in">' +
        '<div class="spf-sticky">' +
          '<div class="spf-top">' +
            '<div><h2>Fish</h2><p>Pick water and species — retunes What\'s hot and depth</p></div>' +
            '<div class="spf-acts">' +
              '<button type="button" class="spf-rigs" aria-label="Rigs and knots"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><path d="M12 14a4 4 0 1 1-4 4"/><path d="M12 3l3 3"/></svg><span>Rigs &amp; knots</span></button>' +
              '<button type="button" class="spf-x" aria-label="Close fish drawer">×</button>' +
            "</div>" +
          "</div>" +
        "</div>" +
        '<nav class="spf-rail" aria-label="Filter fish by water and species">' +
          '<div class="spg-rail" role="tablist" aria-label="Water group"></div>' +
          '<div class="sp-tabs" aria-label="Species multi-select"></div>' +
          '<div class="spf-status" aria-live="polite"></div>' +
        "</nav>" +
        '<section class="sp" aria-label="Species guide"><div class="sp-pane" role="tabpanel"><p class="sp-note">Loading guide…</p></div></section>' +
      "</div>";

    var inner = full.querySelector(".spf-in");
    var groupRow = full.querySelector(".spg-rail");
    var chipRowEl = full.querySelector(".spf-rail .sp-tabs");
    var statusEl = full.querySelector(".spf-status");
    var paneEl = full.querySelector(".spf .sp-pane");
    var curGuide = defaultTab(activeGroup);
    var renderedKey = "";
    var expandedWaters = false;

    function sortedGroupTabs() {
      var now = nowMarks(activeGroup), list = groupTabs(activeGroup).slice();
      var rank = function (t) { return (picks.indexOf(t.id) >= 0 ? 2 : 0) + (now && now[t.id] ? 1 : 0); };
      list.sort(function (a, b) { return rank(b) - rank(a); });
      return list;
    }
    function paintGuide(id) {
      var list = groupTabs(activeGroup);
      if (!id || !list.some(function (t) { return t.id === id; })) id = defaultTab(activeGroup);
      if (id !== curGuide) expandedWaters = false;
      curGuide = id;
      Array.prototype.forEach.call(chipRowEl.querySelectorAll(".sp-tab"), function (b) {
        b.classList.toggle("viewing", b.getAttribute("data-id") === curGuide);
      });
      if (!data) return;
      var g = (data.species || {})[curGuide], tab = tabById(curGuide) || ensureCatalog(curGuide, g);
      if (activeGroup === "saltwater" || guideSupportsGroup(g, activeGroup)) {
        paneEl.innerHTML = pane(guideSupportsGroup(g, activeGroup) ? g : null, tab, "", paneEl.clientWidth);
      } else {
        paneEl.innerHTML = lensWatersPane(activeGroup, tab, expandedWaters);
      }
      if (window.SalishRigs) window.SalishRigs.linkify(paneEl);
      paneEl.style.animation = "none"; void paneEl.offsetWidth; paneEl.style.animation = "";
    }
    function paintRail(preserveScroll, keepOrder) {
      var grpObj = groupById(activeGroup) || groups[0];
      if (groupRow.childElementCount !== groups.length) {
        groupRow.innerHTML = groups.map(function (g) {
          var on = g.id === activeGroup;
          return '<button type="button" class="spg-btn" role="tab" aria-selected="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-group="' + esc(g.id) + '">' + esc(g.label) + "</button>";
        }).join("");
      } else {
        Array.prototype.forEach.call(groupRow.querySelectorAll(".spg-btn"), function (b) {
          var on = b.getAttribute("data-group") === activeGroup;
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
        });
      }
      var tabs = groupTabs(activeGroup);
      if (!tabs.some(function (t) { return t.id === curGuide; })) curGuide = defaultTab(activeGroup);
      var now = nowMarks(activeGroup);
      var nowSig = now ? Object.keys(now).sort().join(",") : "";
      var key = activeGroup + ":" + tabs.map(function (t) { return t.id; }).join(",") + ":" + (showNow ? "1" : "0") + ":" + nowSig;
      if (!keepOrder || key !== renderedKey) {
        renderedKey = key;
        var ordered = sortedGroupTabs();
        chipRowEl.innerHTML =
          '<button type="button" class="sp-tab" aria-pressed="' + (!picks.length) + '" data-id="all" style="--c:#5FB3A3"><i aria-hidden="true"></i>All</button>' +
          tabButtons(ordered, picks, "aria-pressed", now, curGuide);
      } else {
        Array.prototype.forEach.call(chipRowEl.querySelectorAll(".sp-tab"), function (b) {
          var id = b.getAttribute("data-id");
          var on = id === "all" ? !picks.length : picks.indexOf(id) >= 0;
          b.setAttribute("aria-pressed", String(on));
          b.classList.toggle("viewing", id !== "all" && id === curGuide);
        });
      }
      markSoon(chipRowEl, activeGroup);
      if (picks.length) {
        var names = picks.map(function (id) { var t = tabById(id); return t ? t.label : id; }).join(", ");
        statusEl.innerHTML = '<span>Filtering: <strong>' + esc(names) + "</strong> · " + esc(grpObj.label) + '</span><button type="button" class="sp-clear">Clear</button>';
      } else {
        statusEl.innerHTML = "<span>Showing all <strong>" + esc(grpObj.label) + "</strong> fish · tap one or more to filter</span>";
      }
    }

    groupRow.addEventListener("click", function (e) {
      var b = e.target.closest(".spg-btn");
      if (!b) return;
      setGroup(b.getAttribute("data-group"), onSel);
      curGuide = defaultTab(activeGroup);
      paintRail(false, false);
      paintGuide(curGuide);
    });
    groupRow.addEventListener("keydown", function (e) {
      var ids = groups.map(function (g) { return g.id; }), i = ids.indexOf(activeGroup);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        var next = ids[(i + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length];
        setGroup(next, onSel);
        curGuide = defaultTab(activeGroup);
        paintRail(false, false);
        paintGuide(curGuide);
        var btn = groupRow.querySelector('.spg-btn[data-group="' + next + '"]');
        if (btn) btn.focus();
      }
    });
    chipRowEl.addEventListener("click", function (e) {
      var b = e.target.closest(".sp-tab");
      if (!b) return;
      e.stopPropagation();
      var id = b.getAttribute("data-id");
      if (id === "all") {
        setPicks([], onSel);
        paintRail(true, true);
        paintGuide(curGuide);
      } else {
        toggle(id, onSel);
        curGuide = id;
        paintRail(true, true);
        paintGuide(id);
        scrollIntoRow(chipRowEl, b);
      }
    });
    statusEl.addEventListener("click", function (e) {
      if (!e.target.closest(".sp-clear")) return;
      setPicks([], onSel);
      paintRail(false, true);
      paintGuide(curGuide);
    });
    paneEl.addEventListener("click", function (e) {
      var wbtn = e.target.closest("[data-open-water]");
      if (wbtn) {
        var wid = wbtn.getAttribute("data-open-water");
        close();
        if (window.SalishWaters && window.SalishWaters.openWater) window.SalishWaters.openWater(wid);
        return;
      }
      var more = e.target.closest("[data-show-all]");
      if (more) { expandedWaters = true; paintGuide(curGuide); return; }
      var sw = e.target.closest("[data-sw-guide]");
      if (sw) {
        var sid = sw.getAttribute("data-sw-guide");
        setGroup("saltwater", onSel);
        curGuide = sid;
        paintRail(false, false);
        paintGuide(sid);
        return;
      }
      var a = e.target.closest("a[data-src]");
      if (!a) return;
      e.preventDefault();
      var t = paneEl.querySelector('.sp-src li[data-n="' + a.getAttribute("data-src") + '"]');
      var fd = t && t.closest("details");
      if (fd) fd.open = true;
      if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); if (t.animate) t.animate([{ background: "rgba(95,179,163,.28)" }, { background: "rgba(95,179,163,0)" }], { duration: 1400 }); }
    });

    var onSel = onSelect(function (ids, hint) {
      if (!full) return;
      if (hint && groupTabs(activeGroup).some(function (t) { return t.id === hint; })) curGuide = hint;
      paintRail(true, true);
      paintGuide(curGuide);
    });
    var onNow = function () { if (full) paintRail(true, false); };
    var onData = function () { if (full) { paintRail(true, false); paintGuide(curGuide); } };
    var onRuns = function () { if (full) { paintRail(true, false); if (activeGroup !== "saltwater") paintGuide(curGuide); } };
    nowFns.push(onNow);
    dataReadyFns.push(onData);
    document.addEventListener("salishruns:ready", onRuns);
    if (window.SalishWaters && window.SalishWaters.ready) window.SalishWaters.ready.then(function () { if (full) { paintRail(true, false); if (activeGroup !== "saltwater") paintGuide(curGuide); } });
    if (window.SalishTime && window.SalishTime.onChange) window.SalishTime.onChange(onRuns);
    drawerCleanup = function () {
      offSelect(onSel);
      nowFns = nowFns.filter(function (f) { return f !== onNow; });
      dataReadyFns = dataReadyFns.filter(function (f) { return f !== onData; });
      document.removeEventListener("salishruns:ready", onRuns);
    };

    full.addEventListener("click", function (e) { if (e.target === full) close(); });
    full.querySelector(".spf-x").addEventListener("click", close);
    full.querySelector(".spf-rigs").addEventListener("click", function () { if (window.SalishRigs) window.SalishRigs.open({}); });
    document.body.appendChild(full);
    paintRail(false);
    load().then(function () { if (full) { paintRail(true); paintGuide(curGuide); } });
    if (data) paintGuide(curGuide);

    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "true");
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (full) full.classList.add("open"); }); });
    var selBtn = groupRow.querySelector('.spg-btn[aria-selected="true"]');
    if (selBtn) selBtn.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && full) { e.stopImmediatePropagation(); close(); } }, true);

  // Layers panel: "Show what's running now" (in-now dots, run cards, badges).
  function nowToggle() {
    var lp = document.getElementById("layers");
    if (!lp || document.getElementById("spNow")) return;
    var wrap = document.createElement("div");
    wrap.className = "sp-lg";
    wrap.innerHTML = '<p class="group">Fish</p><label><input type="checkbox" id="spNow"' + (showNow ? " checked" : "") + "> Show what's running now</label>";
    var h = lp.querySelector("h2");
    lp.insertBefore(wrap, h ? h.nextSibling : lp.firstChild);
    wrap.querySelector("input").addEventListener("change", function (e) { setShowNow(e.target.checked); });
  }

  // Apply the remembered picks to the depth layer once both are ready.
  function tuneWhenReady() {
    var tries = 0;
    load().then(function () {
      (function go() { if (!picks.length || tuneMap() || ++tries > 40) return; setTimeout(go, 500); })();
      if (picks.length || activeGroup !== "saltwater") {
        var f = function () { fire(true); };
        if (document.readyState === "complete") setTimeout(f, 0); else addEventListener("load", f);
      }
    });
  }

  function wire() {
    var fb = document.getElementById("fishBtn");
    if (fb && !fb._sp) {
      fb._sp = true;
      fb.setAttribute("aria-label", "Fish guide");
      fb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5.5C5.5 4.3 8.6 4.3 12 6c3.4-1.7 6.5-1.7 9-.5v13c-2.5-1.2-5.6-1.2-9 .5-3.4-1.7-6.5-1.7-9-.5z"/><path d="M12 6v13"/></svg><span>Fish</span>';
      fb.addEventListener("click", function () { if (full) close(); else open(); });
    }
    paintFishBtn();
    nowToggle();
    tuneWhenReady();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();

  window.SalishSpecies = {
    render: render, open: open, close: close, load: load,
    select: function (id) { if (id === "all" || tabById(id)) select(id); },
    selected: firstOrAll,
    selectedList: function () { return picks.slice(); },
    setSelected: function (ids) { setPicks(ids); },
    toggle: function (id) { if (id === "all" || tabById(id)) toggle(id); },
    isPicked: isPicked,
    focus: focus,
    group: function () { return activeGroup; },
    setGroup: function (gid) { setGroup(gid); },
    groups: function () { return groups.map(function (g) { return { id: g.id, label: g.label, species: g.species.slice() }; }); },
    label: function (id) { var t = tabById(id); return t ? t.label : String(id || ""); },
    showNow: function () { return showNow; },
    setShowNow: setShowNow,
    depthRange: depthRange
  };
})();
