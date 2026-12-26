// MAP-1b: Permanent, fail-closed #map-legend (AO-032 §1b).
// Reads only real map layers and DOM markers on /map; never invents a mark.
// Layers that are OFF, unloaded, or whose feed/source failed hide automatically.
(function () {
  "use strict";
  var COLLAPSE_KEY = "st_legend_collapsed";
  var failedSources = Object.create(null);
  var root = null, listEl = null, toggleEl = null;
  var collapsed = false, rafId = 0, lastSig = "";

  function isLight() { return !!(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light"); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function boxChecked(sel) {
    if (!sel || !document.querySelector) return true;
    var el = document.querySelector(sel);
    return !!(el && el.checked && !el.disabled);
  }
  function layerVisible(map, src, lyr, minZ) {
    if (!map || typeof map.getLayer !== "function" || typeof map.getSource !== "function") return false;
    if (src && (failedSources[src] || !map.getSource(src))) return false;
    if (!map.getLayer(lyr)) return false;
    try { if (map.getLayoutProperty(lyr, "visibility") === "none") return false; } catch (e) { return false; }
    if (typeof minZ === "number" && typeof map.getZoom === "function" && map.getZoom() < minZ) return false;
    return true;
  }
  function hasDom(sel) {
    var host = document.getElementById("map");
    if (!host || !host.querySelectorAll) return false;
    var nodes = host.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) if (!nodes[i].style || nodes[i].style.display !== "none") return true;
    return false;
  }

  function swatchSvg(id, L) {
    var h = L ? "#F3EFE4" : "#0B0E13", w = L ? "#3E6B76" : "#112233", s = "";
    if (id === "currents") {
      var fl = L ? "#1D6B6E" : "#22D3EE", eb = L ? "#9A5B04" : "#F59E0B";
      s = '<circle cx="14" cy="14" r="11" fill="' + h + '" stroke="' + fl + '" stroke-width="1.6"/><path d="M14 6l5 12-5-3-5 3z" fill="' + fl + '"/><circle cx="22" cy="22" r="3.5" fill="' + eb + '" stroke="' + h + '" stroke-width="1.2"/>';
    } else if (id === "wind") {
      var wc = L ? "#1D6B6E" : "#7ED4C1";
      s = '<circle cx="14" cy="14" r="10.5" fill="' + h + '" stroke="' + wc + '" stroke-width="1.6"/><path d="M8 14h11m-4-4l4 4-4 4" fill="none" stroke="' + wc + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (id === "holes") {
      s = '<polygon points="14,3 25,14 14,25 3,14" fill="' + (L ? "#15803D" : "#A3E635") + '" stroke="' + h + '" stroke-width="1.8"/><circle cx="14" cy="14" r="3" fill="' + h + '"/>';
    } else if (id === "launch") {
      s = '<rect x="4" y="4" width="20" height="20" rx="5" fill="' + (L ? "#B45309" : "#FBBF24") + '" stroke="' + h + '" stroke-width="1.6"/><path d="M14 8v11m-3-8h6m-7 4c0 3 2 5 4 5s4-2 4-5" fill="none" stroke="' + (L ? "#F5F2E8" : "#0B0E13") + '" stroke-width="1.8" stroke-linecap="round"/>';
    } else if (id === "pier") {
      s = '<polygon points="8,4 20,4 25,14 20,24 8,24 3,14" fill="' + (L ? "#1D6B6E" : "#38BDF8") + '" stroke="' + h + '" stroke-width="1.6"/><path d="M8 11h12M14 11v9" fill="none" stroke="' + (L ? "#F5F2E8" : "#0B0E13") + '" stroke-width="2.2" stroke-linecap="round"/>';
    } else if (id === "beach") {
      s = '<circle cx="14" cy="14" r="10.5" fill="#6EC2C4" stroke="' + h + '" stroke-width="1.6"/><path d="M7 12c2-1.8 4-1.8 7 0s5 1.8 7 0M7 17c2-1.8 4-1.8 7 0s5 1.8 7 0" fill="none" stroke="#1A2B2A" stroke-width="1.8" stroke-linecap="round"/>';
    } else if (id === "depth") {
      var dc = L ? "#DCE6E4" : "#B8DDF0";
      s = '<rect x="2" y="5" width="24" height="18" rx="4" fill="' + w + '"/><path d="M4 16c5-5 10-5 20 0" fill="none" stroke="' + dc + '" stroke-width="1.6" stroke-linecap="round"/><path d="M4 11c5-3 10-3 20 0" fill="none" stroke="' + dc + '" stroke-width="1" opacity="0.65"/>';
    } else if (id === "bands") {
      s = '<rect x="2" y="5" width="24" height="18" rx="4" fill="' + w + '"/><rect x="4" y="8" width="20" height="12" rx="3" fill="' + (L ? "#5A8790" : "#22D3EE") + '" opacity="0.55"/>';
    } else if (id === "soundings") {
      var sc = L ? "#10324A" : "#DCEBF7";
      s = '<rect x="3" y="5" width="22" height="18" rx="4" fill="' + (L ? "#EFEAD8" : "#162030") + '" stroke="' + sc + '" stroke-width="1.2"/><text x="14" y="18" text-anchor="middle" font-family="monospace" font-size="11" font-weight="700" fill="' + sc + '">ft</text>';
    } else if (id === "marine") {
      s = '<rect x="2" y="5" width="24" height="18" rx="4" fill="' + w + '"/><line x1="4" y1="14" x2="24" y2="14" stroke="' + (L ? "#1A2B2A" : "#020617") + '" stroke-width="4.4" stroke-dasharray="6 4"/><line x1="4" y1="14" x2="24" y2="14" stroke="' + (L ? "#67E8F9" : "#22D3EE") + '" stroke-width="2" stroke-dasharray="6 4"/>';
    } else if (id === "shellfish") {
      var shc = L ? "#B42318" : "#F472B6";
      s = '<path d="M14 3l9 4v6c0 5.5-3.8 9.6-9 11.5C8.8 22.6 5 18.5 5 13V7z" fill="' + shc + '" fill-opacity="0.24" stroke="' + shc + '" stroke-width="1.8"/><path d="M14 9v6m0 3.2v.6" stroke="' + shc + '" stroke-width="2.2" stroke-linecap="round"/>';
    } else if (id === "stocking") {
      var stc = L ? "#14595C" : "#7CFFB2";
      s = '<circle cx="14" cy="14" r="10.5" fill="' + stc + '" fill-opacity="0.22" stroke="' + stc + '" stroke-width="1.6"/><polygon points="14,6 16.2,11.6 22,12 17.5,15.6 18.9,21.2 14,18 9.1,21.2 10.5,15.6 6,12 11.8,11.6" fill="' + stc + '"/>';
    } else if (id === "waters") {
      var wtc = L ? "#1D6B6E" : "#38BDF8";
      s = '<rect x="3" y="6" width="22" height="16" rx="8" fill="' + wtc + '" fill-opacity="0.22" stroke="' + wtc + '" stroke-width="1.6"/><path d="M7 12c2-1.5 4-1.5 7 0s5 1.5 7 0M7 16c2-1.5 4-1.5 7 0s5 1.5 7 0" fill="none" stroke="' + wtc + '" stroke-width="1.7" stroke-linecap="round"/>';
    } else if (id === "border") {
      s = '<rect x="2" y="5" width="24" height="18" rx="4" fill="' + w + '"/><line x1="4" y1="14" x2="24" y2="14" stroke="#FFFFFF" stroke-width="3.6" opacity="0.7"/><line x1="4" y1="14" x2="24" y2="14" stroke="#0F141A" stroke-width="1.8" stroke-dasharray="4 3"/>';
    } else if (id === "waypoints") {
      s = '<path d="M14 4a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z" fill="' + (L ? "#9A5B04" : "#F59E0B") + '" stroke="' + h + '" stroke-width="1.5"/><circle cx="14" cy="11" r="2.5" fill="' + h + '"/>';
    } else {
      s = '<circle cx="14" cy="14" r="10" fill="#22D3EE" fill-opacity="0.24"/><circle cx="14" cy="14" r="5" fill="#22D3EE" stroke="' + h + '" stroke-width="1.8"/>';
    }
    return '<svg viewBox="0 0 28 28" aria-hidden="true">' + s + "</svg>";
  }

  // Real /map layers & markers only (app.js, depth.js, soundings.js, hotspots.js, overlays.js, places.js, stocking.js, waters.js, border.js, discover.js, gps.js).
  var ENTRIES = [
    { id: "currents", label: "Tidal currents", source: "NOAA CO-OPS", toggle: 'input[data-layer="currents"]', dom: "button.mk:not(.wind)", needPred: true },
    { id: "wind", label: "Live wind", source: "NOAA NDBC", toggle: 'input[data-layer="wind"]', dom: "button.mk.wind" },
    { id: "holes", label: "Fishing holes & banks", source: "NOAA · WDFW", toggle: "#hsLayer", src: "hs-pts", lyr: "hs-pt" },
    { id: "launch", label: "Boat launches", source: "WDFW · Ecology", toggle: 'input[data-place="launch"]', src: "pl-launch", lyr: "pl-launch-pt" },
    { id: "pier", label: "Public fishing piers", source: "WDFW · Ecology", toggle: 'input[data-place="pier"]', src: "pl-pier", lyr: "pl-pier-pt" },
    { id: "beach", label: "Shore & beach access", source: "Ecology Atlas", toggle: 'input[data-place="beach"]', src: "pl-beach", lyr: "pl-beach-pt" },
    { id: "depth", label: "Depth lines (ft)", source: "NOAA BlueTopo", toggle: 'input[data-layer="depth"]', src: "depth", lyr: "contours", minZ: 8 },
    { id: "bands", label: "Depth bands", source: "NOAA BlueTopo", toggle: 'input[data-layer="bands"]', src: "depth", lyr: "bands" },
    { id: "soundings", label: "Depth numbers (ft)", source: "NOAA ENC", toggle: "#sndLayer", src: "st-soundings", lyr: "st-soundings-txt", minZ: 9 },
    { id: "marine", label: "WDFW Marine Areas", source: "WDFW", toggle: "#maLayer", src: "marine-area-lines", lyr: "ma-line" },
    { id: "shellfish", label: "Shellfish closures", source: "WA DOH", toggle: "#shLayer", src: "shellfish", lyr: "sh-edge" },
    { id: "stocking", label: "Stocked trout lakes", source: "WDFW", toggle: "#stLayer", src: "st-lakes", lyr: "st-pt" },
    { id: "waters", label: "Rivers & lakes", source: "WDFW · USGS", toggle: "#wLayer", dom: "button.wpill" },
    { id: "border", label: "US–CA border", source: "NOAA OCS", toggle: "#bdLayer", src: "border", lyr: "bd-line" },
    { id: "waypoints", label: "My waypoints", source: "On this device", toggle: "#wpLayer", dom: "button.wp-pin:not(.temp)" },
    { id: "gps", label: "Your GPS fix", source: "Device GPS", toggle: null, src: "st-gps-fix", lyr: "st-gps-fix-dot" }
  ];

  function entryVisible(e, map) {
    if (e.needPred && window.SalishPredictionsFailed) return false;
    if (e.toggle && !boxChecked(e.toggle)) return false;
    return e.dom ? hasDom(e.dom) : layerVisible(map, e.src, e.lyr, e.minZ);
  }

  function ensureDom() {
    if (root) return root;
    root = document.getElementById("map-legend");
    if (!root) {
      root = document.createElement("section");
      root.id = "map-legend";
      root.setAttribute("role", "region");
      root.setAttribute("aria-label", "Map legend");
      root.hidden = true;
      root.innerHTML =
        '<div class="ml-head"><button type="button" class="ml-toggle" id="map-legend-toggle" aria-expanded="true" aria-controls="map-legend-list">' +
        '<span class="ml-title">Map Key</span><span class="ml-chev" aria-hidden="true">▾</span></button></div>' +
        '<ul class="ml-list" id="map-legend-list"></ul>';
      if (document.body) document.body.appendChild(root);
    }
    toggleEl = document.getElementById("map-legend-toggle");
    listEl = document.getElementById("map-legend-list");
    if (toggleEl && !toggleEl._mlBound) {
      toggleEl._mlBound = true;
      toggleEl.addEventListener("click", function () { setCollapsed(!collapsed, true); });
    }
    if (listEl && !listEl._mlBound) {
      listEl._mlBound = true;
      listEl.addEventListener("click", function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest(".ml-item") : null;
        var sel = btn && btn.getAttribute("data-toggle");
        if (!sel) return;
        var box = document.querySelector(sel);
        if (box && !box.disabled) {
          box.checked = !box.checked;
          box.dispatchEvent(new Event("change", { bubbles: true }));
          scheduleRefresh();
        }
      });
    }
    return root;
  }

  function applyCollapsed(n) {
    if (!root || !toggleEl) return;
    root.classList.toggle("is-collapsed", collapsed);
    toggleEl.setAttribute("aria-expanded", String(!collapsed));
    var t = toggleEl.querySelector(".ml-title"), ch = toggleEl.querySelector(".ml-chev");
    if (t) t.textContent = "Map Key (" + n + ")";
    if (ch) ch.textContent = collapsed ? "▴" : "▾";
  }

  function setCollapsed(v, persist) {
    collapsed = !!v;
    if (persist) lsSet(COLLAPSE_KEY, collapsed ? "1" : "0");
    applyCollapsed(listEl ? listEl.children.length : 0);
  }

  function visibleEntries() {
    var map = window.SalishMap || null, out = [];
    for (var i = 0; i < ENTRIES.length; i++) {
      try { if (entryVisible(ENTRIES[i], map)) out.push(ENTRIES[i]); } catch (err) { /* fail closed */ }
    }
    return out;
  }

  function refresh() {
    ensureDom();
    if (!root || !listEl) return [];
    var items = visibleEntries(), light = isLight();
    if (!items.length) {
      root.hidden = true; lastSig = ""; listEl.innerHTML = "";
      applyCollapsed(0);
      return items;
    }
    root.hidden = false;
    var sig = (light ? "L:" : "D:") + items.map(function (it) { return it.id; }).join(",");
    if (sig !== lastSig) {
      lastSig = sig;
      listEl.innerHTML = items.map(function (it) {
        var a = it.toggle ? ' data-toggle="' + esc(it.toggle) + '" title="Hide ' + esc(it.label) + '"' : ' data-static="1"';
        return '<li class="ml-row" data-mark="' + esc(it.id) + '"><button type="button" class="ml-item"' + a + ">" +
          '<span class="ml-swatch">' + swatchSvg(it.id, light) + '</span><span class="ml-tx"><span class="ml-label">' +
          esc(it.label) + '</span><span class="ml-src">' + esc(it.source) + "</span></span></button></li>";
      }).join("");
    }
    applyCollapsed(items.length);
    return items;
  }

  function scheduleRefresh() {
    if (rafId) return;
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    rafId = raf(function () { rafId = 0; refresh(); });
  }

  function bindMap(map) {
    if (!map || map._mlBound || !map.on) return;
    map._mlBound = true;
    ["styledata", "sourcedata", "idle", "zoomend"].forEach(function (ev) { map.on(ev, scheduleRefresh); });
    map.on("error", function (e) { if (e && e.sourceId) { failedSources[e.sourceId] = true; scheduleRefresh(); } });
  }

  function boot() {
    collapsed = lsGet(COLLAPSE_KEY) === "1";
    ensureDom();
    var panel = document.getElementById("layers");
    if (panel) panel.addEventListener("change", scheduleRefresh);
    var mapEl = document.getElementById("map");
    if (mapEl && typeof MutationObserver === "function") {
      new MutationObserver(scheduleRefresh).observe(mapEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    }
    ["salish:predictions", "salish:predictions-failed", "salish:theme", "salish:waypoints", "salish:online", "offline"].forEach(function (ev) {
      window.addEventListener(ev, scheduleRefresh);
    });
    if (window.SalishMap) bindMap(window.SalishMap);
    refresh();
  }

  function start() {
    if (window.SalishReady) {
      if (window.requestIdleCallback) window.requestIdleCallback(boot, { timeout: 600 });
      else setTimeout(boot, 0);
    } else {
      window.addEventListener("salish:ready", function () { if (window.SalishMap) bindMap(window.SalishMap); boot(); }, { once: true });
    }
  }

  window.SalishLegend = {
    refresh: refresh,
    entries: function () { return ENTRIES.slice(); },
    visibleIds: function () { return visibleEntries().map(function (e) { return e.id; }); },
    isCollapsed: function () { return collapsed; },
    setCollapsed: function (v) { setCollapsed(v, true); },
    markSourceFailed: function (id) { if (id) { failedSources[id] = true; refresh(); } },
    clearSourceFailed: function (id) { if (id) { delete failedSources[id]; refresh(); } }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
