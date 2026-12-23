// SalishTides species guides and the "What are you after?" filter.
//  - Spot card: a "How to fish here" section with one tab per species.
//  - Top bar "Fish" button: the same guide full screen, without a spot.
//  - Map chip row: pick one species and the whole app follows it: the depth
//    layer (window.SalishDepth.highlight), the tab in every card, and a
//    window event "salish:species" {detail:{id}} for other layers.
//    Species whose run is in now (window.SalishRuns.activeNow) get a dot and
//    sort first. "All" clears the filter (detail.id === "all").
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
  var MAX_FT = 300, KEY = "st-species", uid = 0, dataP = null, data = null;
  var GENERIC = { point: 1, pt: 1, head: 1, sound: 1, bay: 1, island: 1, the: 1, of: 1, wa: 1, west: 1, east: 1, north: 1, south: 1, buoy: 1, strait: 1, de: 1, juan: 1, fuca: 1, "c-man": 1, cman: 1, area: 1, new: 1 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https?:\/\//i.test(u || "") ? u : "#"; }
  function tabById(id) { return TABS.filter(function (t) { return t.id === id; })[0]; }
  function load() {
    if (!dataP) dataP = fetch("./data/species.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .catch(function () { return { species: {} }; })
      .then(function (d) { data = d; return d; });
    return dataP;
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

  // ---- shared selection: one species for the whole app, remembered ----
  // "all" means no filter; card tabs then open on the first in-season fish.
  var selected = (function () { try { var v = localStorage.getItem(KEY); return v === "all" || tabById(v) ? v : "all"; } catch (e) { return "all"; } })();
  var listeners = [];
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
    var r = selected === "all" ? null : depthRange(selected);
    try {
      if (r && D.highlight) D.highlight(r[0], r[1]);
      else if (D.clear) D.clear();
      else if (D.highlight) D.highlight(null, null);
    } catch (e) { /* depth layer not ready yet */ return false; }
    return true;
  }
  function select(id, from) {
    var changed = id !== selected;
    selected = id;
    try { localStorage.setItem(KEY, id); } catch (e) { /* private mode */ }
    tuneMap();
    listeners.forEach(function (fn) { if (fn !== from) fn(id); });
    if (changed) { try { window.dispatchEvent(new CustomEvent("salish:species", { detail: { id: id } })); } catch (e) { /* old browser */ } }
  }
  function onSelect(fn) { listeners.push(fn); return fn; }
  function offSelect(fn) { listeners = listeners.filter(function (f) { return f !== fn; }); }
  function defaultTab() {
    if (selected !== "all") return selected;
    var now = runsNow();
    if (now) for (var i = 0; i < TABS.length; i++) if (now[TABS[i].id]) return TABS[i].id;
    return "chinook";
  }

  // ---- styles ----
  var css = [
    ".sp{margin:18px -16px 0;padding:16px 16px 4px;border-top:1px solid rgba(255,255,255,.08)}",
    ".sp-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 10px}",
    ".sp-h h4{margin:0;font-size:18px;font-weight:700;letter-spacing:-.01em}",
    ".sp-h span{font-size:12px;color:var(--muted)}",
    ".sp-tabs{display:flex;gap:6px;overflow-x:auto;scroll-snap-type:x proximity;padding:4px;margin:0 -4px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch;",
    "  border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}",
    ".sp-tabs::-webkit-scrollbar{display:none}",
    ".sp-tab{position:relative;flex:0 0 auto;scroll-snap-align:start;display:inline-flex;align-items:center;gap:7px;height:44px;padding:0 16px;border-radius:999px;border:1px solid transparent;",
    "  background:transparent;color:var(--muted);font:600 15px/1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .2s,color .2s,border-color .2s,box-shadow .2s}",
    ".sp-tab:hover{color:var(--text);background:rgba(255,255,255,.05)}",
    ".sp-tab:focus-visible{outline:2px solid var(--teal);outline-offset:1px}",
    ".sp-tab i{width:8px;height:8px;border-radius:50%;background:var(--c);box-shadow:0 0 8px var(--c);opacity:.75}",
    ".sp-tab[aria-selected=true],.sp-tab[aria-pressed=true]{color:#fff;background:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.06));border-color:rgba(255,255,255,.18);",
    "  box-shadow:0 4px 16px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.18)}",
    ".sp-tab[aria-selected=true] i,.sp-tab[aria-pressed=true] i{opacity:1}",
    ".sp-tab.soon{opacity:.62}",
    ".sp-tab .now{position:absolute;top:7px;right:7px;width:7px;height:7px;border-radius:50%;background:#7FE0B0;box-shadow:0 0 0 2px rgba(15,20,26,.9),0 0 8px #7FE0B0;animation:spnow 2.4s ease-in-out infinite}",
    "@keyframes spnow{50%{box-shadow:0 0 0 2px rgba(15,20,26,.9),0 0 14px #7FE0B0}}",
    ".sp-pane{animation:spfade .28s ease both}",
    "@keyframes spfade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
    ".sp-one{font-size:16px;font-weight:600;margin:2px 0 4px}",
    ".sp-aka{font-size:13px;color:var(--muted);margin:0 0 8px}",
    ".sp-sec{margin:16px 0 0}",
    ".sp-sec>h5{margin:0 0 8px;font:700 11px/1 Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}",
    ".sp-fold{border-top:1px solid rgba(255,255,255,.06);padding-top:4px}",
    ".sp-fold>summary{list-style:none;display:flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}",
    ".sp-fold>summary::-webkit-details-marker{display:none}",
    ".sp-fold>summary h5{margin:0;font:700 11px/1 Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}",
    ".sp-fold>summary span{font:700 11px/1 Inter,system-ui,sans-serif;padding:4px 8px;border-radius:999px;background:rgba(255,255,255,.08);color:var(--muted)}",
    ".sp-fold>summary::after{content:'';margin-left:auto;width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);transition:transform .2s}",
    ".sp-fold[open]>summary::after{transform:rotate(-135deg)}",
    ".sp-fold[open]>summary{margin-bottom:6px}",
    ".sp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}",
    ".sp-list li{font-size:14px;line-height:1.45}",
    ".sp-tile{padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07)}",
    ".sp-tile b{display:block;font-size:15px;margin-bottom:2px}",
    ".sp-tile.here{border-color:rgba(95,179,163,.6);background:linear-gradient(135deg,rgba(95,179,163,.2),rgba(95,179,163,.05));box-shadow:0 0 0 1px rgba(95,179,163,.2),0 6px 20px rgba(95,179,163,.12)}",
    ".sp-badge{display:inline-block;margin-left:6px;padding:3px 8px;border-radius:999px;font:700 10px/1 Inter,system-ui,sans-serif;letter-spacing:.08em;vertical-align:2px;background:rgba(255,255,255,.1);color:var(--muted)}",
    ".sp-badge.here{background:var(--teal);color:#0F141A}",
    ".sp-badge.easy{background:rgba(127,199,154,.2);color:#9FE0B6}",
    ".sp-speed{display:inline-flex;align-items:center;gap:6px;margin-top:6px;padding:5px 10px;border-radius:999px;background:rgba(79,163,224,.15);color:#A9D3F2;font:600 12px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}",
    ".sp-speed svg{width:14px;height:14px}",
    ".sp sup a,.sp-src a{color:var(--teal);text-decoration:none}",
    ".sp sup{font-size:10px;margin-left:2px;font-weight:700}",
    ".sp-depth{display:block;width:100%;height:auto;margin:4px 0 0}",
    ".sp-depth text{font:600 10px/1 Inter,system-ui,sans-serif;fill:#AEB9C5}",
    ".sp-depth .lab{fill:#E8EDF2;font-size:11px}",
    ".sp-depth .rng{fill:#AEB9C5;font-size:10px;font-variant-numeric:tabular-nums}",
    ".sp-src{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px}",
    ".sp-src li{display:flex;gap:8px;border-radius:10px}",
    ".sp-src .n{flex:0 0 22px;height:22px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.08);font:700 11px/1 Inter,system-ui,sans-serif;color:var(--text)}",
    ".sp-src .meta{color:var(--muted);font-size:12px}",
    ".sp-soon{display:flex;gap:12px;align-items:center;padding:18px 16px;border-radius:16px;border:1px dashed rgba(255,255,255,.15);background:rgba(255,255,255,.03);color:var(--muted);font-size:14px}",
    ".sp-soon svg{flex:0 0 28px;height:28px;opacity:.8}",
    ".sp-rules{display:flex;flex-wrap:wrap;gap:8px}",
    ".sp-rules a{display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border-radius:999px;border:1px solid rgba(95,179,163,.45);color:var(--teal);font-size:13px;font-weight:600;text-decoration:none}",
    ".sp-note{font-size:12px;color:var(--muted);margin:8px 0 0}",
    // top bar button
    "#fishBtn{margin-left:auto;display:inline-flex;align-items:center;gap:6px}",
    "#fishBtn svg{width:20px;height:20px;flex:0 0 20px}",
    "@media (max-width:430px){#fishBtn{padding:0;width:44px;justify-content:center}#fishBtn span{display:none}.bar .brand .pill{display:none}}",
    // map filter row: just above the bottom sheet on phones, beside it on desktop
    ".spm{position:fixed;left:0;right:0;z-index:3;max-width:560px;margin:0 auto;padding:0 10px;transition:opacity .25s,transform .25s;pointer-events:none}",
    ".spm-sub{display:inline-block;max-width:100%;box-sizing:border-box;margin:0 0 6px 4px;padding:5px 10px;border-radius:999px;background:rgba(15,20,26,.78);border:1px solid rgba(255,255,255,.08);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font:600 12px/1.2 Inter,system-ui,sans-serif;color:#E8EDF2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".spm-sub:empty{display:none}",
    ".spm-sub b{color:#7FE0B0;font-weight:700;letter-spacing:.04em}",
    ".spm .sp-tabs{margin:0;pointer-events:auto;background:rgba(15,20,26,.78);backdrop-filter:blur(14px) saturate(1.3);-webkit-backdrop-filter:blur(14px) saturate(1.3);border-color:rgba(255,255,255,.1);box-shadow:0 8px 24px rgba(0,0,0,.35)}",
    ".spm .sp-tab{padding:0 14px;font-size:14px}",
    ".spm .sp-tab[data-id=all]{padding:0 14px 0 12px}",
    ".spm.hide{opacity:0;transform:translateY(8px)}",
    ".spm.hide .sp-tabs{pointer-events:none}",
    "@media (min-width:900px){.spm{left:412px;right:auto;bottom:16px!important;margin:0;max-width:min(640px,calc(100vw - 540px));padding:0}.spm.hide{opacity:1;transform:none}.spm.hide .sp-tabs{pointer-events:auto}}",
    // full-screen guide
    ".spf{position:fixed;inset:0;z-index:30;display:flex;justify-content:center;background:rgba(6,10,14,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .25s}",
    ".spf.open{opacity:1}",
    ".spf-in{position:relative;width:100%;max-width:720px;height:100%;overflow:auto;background:rgba(20,27,35,.9);backdrop-filter:blur(22px) saturate(1.3);-webkit-backdrop-filter:blur(22px) saturate(1.3);",
    "  border-left:1px solid rgba(255,255,255,.06);border-right:1px solid rgba(255,255,255,.06);transform:translateY(24px);transition:transform .32s cubic-bezier(.2,.8,.2,1)}",
    ".spf.open .spf-in{transform:none}",
    ".spf-top{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(env(safe-area-inset-top) + 14px) 16px 12px;",
    "  background:rgba(20,27,35,.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid rgba(255,255,255,.06)}",
    ".spf-top h2{margin:0;font-size:22px;font-weight:750;letter-spacing:-.02em}",
    ".spf-top p{margin:2px 0 0;font-size:13px;color:var(--muted)}",
    ".spf-x{flex:0 0 44px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#fff;font-size:24px;line-height:1;cursor:pointer}",
    ".spf .sp{margin:0;border:0;padding:12px 16px calc(env(safe-area-inset-bottom) + 24px)}",
    ".spf .sp-h{display:none}",
    ".spf .sp-tabs{position:sticky;top:calc(env(safe-area-inset-top) + 82px);z-index:1;background:rgba(28,36,46,.88);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}",
    "@media (min-width:900px){.spf{padding:32px 0}.spf-in{height:auto;max-height:100%;border-radius:24px;border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 80px rgba(0,0,0,.5)}.spf-top{border-radius:24px 24px 0 0}}",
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
  function section(title, inner) { return inner ? '<div class="sp-sec"><h5>' + esc(title) + "</h5>" + inner + "</div>" : ""; }
  // Secondary detail folds away so the card stays short; tap to open.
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

  // Depth band chart: surface (0 ft) to 300 ft, one lane per depth range.
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function rangeText(b) {
    var lo = isNum(b.min_ft), hi = isNum(b.max_ft);
    return lo && hi ? (b.min_ft === b.max_ft ? b.min_ft + " ft" : b.min_ft + "–" + b.max_ft + " ft") : lo ? b.min_ft + "+ ft" : hi ? "to " + b.max_ft + " ft" : "";
  }
  function depthChart(all, color, width) {
    // Bands with at least one number get a lane; open ends run to the edge.
    var bands = all.filter(function (b) { return isNum(b.min_ft) || isNum(b.max_ft); }).map(function (b) {
      return { label: b.label, near_bottom: b.near_bottom, min_ft: isNum(b.min_ft) ? b.min_ft : 0, open_top: !isNum(b.min_ft), max_ft: isNum(b.max_ft) ? b.max_ft : MAX_FT + 1, txt: rangeText(b) };
    });
    if (!bands.length) return "";
    var id = "spd" + (++uid), W = Math.round(Math.max(300, Math.min(width || 340, 720))), L = 8, R = 8, top = 22, lane = 34, H = top + bands.length * lane + 6;
    var x = function (ft) { return L + Math.min(ft, MAX_FT) / MAX_FT * (W - L - R); };
    var grid = "";
    for (var f = 0; f <= MAX_FT; f += 50) {
      var gx = x(f).toFixed(1);
      grid += '<line x1="' + gx + '" x2="' + gx + '" y1="' + (top - 4) + '" y2="' + (H - 4) + '" stroke="rgba(255,255,255,' + (f % 100 ? ".05" : ".1") + ')"/>' +
        '<text x="' + gx + '" y="12" text-anchor="' + (f === 0 ? "start" : f === MAX_FT ? "end" : "middle") + '">' + (f === 0 ? "Surface" : f + (f === MAX_FT ? " ft" : "")) + "</text>";
    }
    var rows = bands.map(function (b, i) {
      var y = top + i * lane, x0 = x(b.min_ft), x1 = Math.max(x(b.max_ft), x0 + 6), deep = b.max_ft > MAX_FT;
      var rng = b.txt + (b.near_bottom ? " · near bottom" : "");
      // Name on the left and range on the right of one line, bar below.
      var room = Math.floor((W - L - R - rng.length * 5.6 - 12) / 6.2), name = String(b.label || "");
      var shown = name.length > room ? name.slice(0, Math.max(4, room - 1)) + "…" : name;
      return '<rect x="' + L + '" y="' + (y + 14) + '" width="' + (W - L - R) + '" height="10" rx="5" fill="rgba(255,255,255,.04)"/>' +
        '<rect x="' + x0.toFixed(1) + '" y="' + (y + 14) + '" width="' + (x1 - x0).toFixed(1) + '" height="10" rx="5" fill="url(#' + id + (b.open_top ? "o" : "") + ')"/>' +
        (b.near_bottom ? '<rect x="' + (x1 - 3).toFixed(1) + '" y="' + (y + 12) + '" width="3" height="14" rx="1.5" fill="#fff"/>' : "") +
        (deep ? '<path d="M' + (W - R - 2) + " " + (y + 15) + 'l5 4-5 4z" fill="' + color + '"/>' : "") +
        '<text x="' + L + '" y="' + (y + 9) + '" class="lab">' + (shown !== name ? "<title>" + esc(name) + "</title>" : "") + esc(shown) + "</text>" +
        '<text x="' + (W - R) + '" y="' + (y + 9) + '" class="rng" text-anchor="end">' + esc(rng) + "</text>";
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
    if (!g) return '<div class="sp-soon">' + SOON_ICON + '<div><b style="color:var(--text)">' + esc(tab.label) + "</b><br>Guide coming soon — the team is verifying sources.</div></div>";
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
          (ts && ts.length === 2 ? '<div><span class="sp-speed">' + SPEED_ICON + "Troll " + Number(ts[0]).toFixed(1) + "–" + Number(ts[1]).toFixed(1) + " kt</span></div>" : "") + "</li>";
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

  function tabButtons(tabs, cur, attr, now) {
    return tabs.map(function (t) {
      var inNow = now && now[t.id];
      return '<button class="sp-tab" ' + attr + '="' + (t.id === cur) + '" data-id="' + t.id + '"' + (attr === "aria-selected" ? ' role="tab"' : "") +
        ' style="--c:' + t.color + '"' + (inNow ? ' aria-description="Run in now"' : "") + '><i aria-hidden="true"></i>' + t.label +
        (inNow ? '<span class="now" aria-hidden="true"></span>' : "") + "</button>";
    }).join("");
  }
  function markSoon(row) {
    load().then(function (d) { Array.prototype.forEach.call(row.querySelectorAll(".sp-tab[data-id]"), function (b) { var id = b.getAttribute("data-id"); if (id !== "all" && !(d.species || {})[id]) b.classList.add("soon"); }); });
  }

  // Build a tabbed guide inside host. spot = current spot name or "".
  function mount(host, spot) {
    var sec = document.createElement("section");
    sec.className = "sp";
    sec.setAttribute("aria-label", "How to fish here");
    var cur = defaultTab();
    sec.innerHTML = '<div class="sp-h"><h4>How to fish here</h4><span>Pick a fish</span></div>' +
      '<div class="sp-tabs" role="tablist" aria-label="Species">' + tabButtons(TABS, cur, "aria-selected", runsNow()) +
      '</div><div class="sp-pane" role="tabpanel"><p class="sp-note">Loading guide…</p></div>';
    host.appendChild(sec);
    var tabsEl = sec.querySelector(".sp-tabs"), paneEl = sec.querySelector(".sp-pane");

    function paint(id, focus) {
      cur = id;
      Array.prototype.forEach.call(tabsEl.children, function (b) {
        var on = b.getAttribute("data-id") === id;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
        if (on && tabsEl.clientWidth) scrollIntoRow(tabsEl, b);
      });
      if (!data) return;
      paneEl.innerHTML = pane((data.species || {})[id], tabById(id), spot, paneEl.clientWidth);
      paneEl.style.animation = "none"; void paneEl.offsetWidth; paneEl.style.animation = "";
    }
    // Follow the map filter and other open guides; unhook once removed.
    var fn = onSelect(function (id) {
      if (!sec.isConnected) { offSelect(fn); return; }
      if (id !== "all" && id !== cur) paint(id);
    });
    function choose(id, focus) { paint(id, focus); select(id, fn); }
    tabsEl.addEventListener("click", function (e) {
      var b = e.target.closest(".sp-tab");
      if (b) { e.stopPropagation(); choose(b.getAttribute("data-id")); }
    });
    tabsEl.addEventListener("keydown", function (e) {
      var i = TABS.map(function (t) { return t.id; }).indexOf(cur);
      if (e.key === "ArrowRight") { e.preventDefault(); choose(TABS[(i + 1) % TABS.length].id, true); }
      if (e.key === "ArrowLeft") { e.preventDefault(); choose(TABS[(i + TABS.length - 1) % TABS.length].id, true); }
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
    load().then(function () { paint(cur); });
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

  // ---- public: full-screen guide ----
  var full = null, lastFocus = null, placeChips = function () {};
  function close() {
    if (!full) return;
    var f = full; full = null;
    f.classList.remove("open");
    setTimeout(function () { f.remove(); }, 260);
    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "false");
    placeChips();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function open() {
    if (full) return;
    lastFocus = document.activeElement;
    full = document.createElement("div");
    full.className = "spf";
    full.setAttribute("role", "dialog");
    full.setAttribute("aria-modal", "true");
    full.setAttribute("aria-label", "Fish guide");
    full.innerHTML = '<div class="spf-in"><div class="spf-top"><div><h2>Fish guide</h2><p>Puget Sound salmon and bottomfish, every tip sourced</p></div>' +
      '<button class="spf-x" aria-label="Close fish guide">×</button></div></div>';
    var inner = full.querySelector(".spf-in");
    mount(inner, "");
    full.addEventListener("click", function (e) { if (e.target === full) close(); });
    full.querySelector(".spf-x").addEventListener("click", close);
    document.body.appendChild(full);
    var fb = document.getElementById("fishBtn");
    if (fb) fb.setAttribute("aria-expanded", "true");
    placeChips();
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (full) full.classList.add("open"); }); });
    var sel = inner.querySelector('.sp-tab[aria-selected="true"]');
    if (sel) sel.focus({ preventScroll: true });
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && full) { e.stopImmediatePropagation(); close(); } }, true);

  // ---- "What are you after?" map filter ----
  function chipRow() {
    if (document.querySelector(".spm")) return;
    var wrap = document.createElement("nav");
    wrap.className = "spm";
    wrap.setAttribute("aria-label", "What are you after? Filter the map by species");
    document.body.appendChild(wrap);
    var row, fn;
    function build() {
      var now = runsNow(), tabs = TABS.slice();
      if (now) tabs.sort(function (a, b) { return (now[b.id] ? 1 : 0) - (now[a.id] ? 1 : 0); }); // stable: in-now first
      var names = [];
      if (now) tabs.forEach(function (t) { (now[t.id] || []).forEach(function (n) { if (n && names.indexOf(n) < 0) names.push(n); }); });
      wrap.innerHTML = '<p class="spm-sub">' + (names.length ? "<b>IN NOW</b> · " + esc(names.slice(0, 3).join(" · ")) + (names.length > 3 ? " +" + (names.length - 3) : "") : "") + "</p>" +
        '<div class="sp-tabs">' +
        '<button class="sp-tab" aria-pressed="' + (selected === "all") + '" data-id="all" style="--c:#5FB3A3"><i aria-hidden="true"></i>All</button>' +
        tabButtons(tabs, selected, "aria-pressed", now) + "</div>";
      row = wrap.querySelector(".sp-tabs");
      markSoon(row);
      requestAnimationFrame(function () { var on = row.querySelector('[aria-pressed="true"]'); if (on) scrollIntoRow(row, on); });
    }
    function paint(id) {
      Array.prototype.forEach.call(row.children, function (b) {
        var on = b.getAttribute("data-id") === id;
        b.setAttribute("aria-pressed", String(on));
        if (on && row.clientWidth) scrollIntoRow(row, b);
      });
    }
    build();
    fn = onSelect(paint);
    wrap.addEventListener("click", function (e) {
      var b = e.target.closest(".sp-tab");
      if (!b) return;
      e.stopPropagation();
      var id = b.getAttribute("data-id");
      if (id === selected && id !== "all") id = "all"; // tap the active chip again to clear
      paint(id); select(id, fn);
    });
    // runs.js loads its data after this file: rebuild when it says it is ready.
    document.addEventListener("salishruns:ready", function () { build(); placeChips(); });
    // Time machine: another day can mean other runs in (dots, order, "IN NOW").
    if (window.SalishTime) window.SalishTime.onChange(function () { build(); placeChips(); });
    // Sit just above the bottom sheet; hide while a spot card or the guide covers it.
    var sheet = document.getElementById("sheet");
    placeChips = function () {
      wrap.style.bottom = (sheet && innerWidth < 900 ? sheet.offsetHeight + 8 : 16) + "px";
      wrap.classList.toggle("hide", !!(sheet && sheet.classList.contains("dim")) || !!full);
    };
    placeChips();
    if (sheet && window.ResizeObserver) new ResizeObserver(function () { placeChips(); }).observe(sheet);
    if (sheet && window.MutationObserver) new MutationObserver(function () { placeChips(); }).observe(sheet, { attributes: true, attributeFilter: ["class"] });
    addEventListener("resize", function () { placeChips(); });
  }

  // Apply the remembered species to the depth layer once both are ready.
  function tuneWhenReady() {
    var tries = 0;
    load().then(function () {
      (function go() { if (selected === "all" || tuneMap() || ++tries > 40) return; setTimeout(go, 500); })();
      // Tell other layers about a remembered species once the page has loaded.
      if (selected !== "all") {
        var fire = function () { try { window.dispatchEvent(new CustomEvent("salish:species", { detail: { id: selected, initial: true } })); } catch (e) { /* old browser */ } };
        if (document.readyState === "complete") setTimeout(fire, 0); else addEventListener("load", fire);
      }
    });
  }

  function wire() {
    var fb = document.getElementById("fishBtn");
    if (fb && !fb._sp) {
      fb._sp = true;
      fb.setAttribute("aria-label", "Fish guide");
      fb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5.5C5.5 4.3 8.6 4.3 12 6c3.4-1.7 6.5-1.7 9-.5v13c-2.5-1.2-5.6-1.2-9 .5-3.4-1.7-6.5-1.7-9-.5z"/><path d="M12 6v13"/></svg><span>Fish</span>'; fb.addEventListener("click", function () { if (full) close(); else open(); }); }
    chipRow();
    tuneWhenReady();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();

  window.SalishSpecies = {
    render: render, open: open, close: close, load: load,
    select: function (id) { if (id === "all" || tabById(id)) select(id); },
    selected: function () { return selected; },
    depthRange: depthRange
  };
})();
