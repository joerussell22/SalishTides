// map-start runs before the panel markup and the parser-blocking map engine.
// Show the real panels immediately, but do not accept layer edits before the
// map owns those controls. Hand off state, never queued clicks.
(function () {
  "use strict";
  var mode = "peek", layers = false, paused = [], notice, observer;
  function byId(id) { return document.getElementById(id); }
  function paint() {
    var panel = byId("layers"), sheet = byId("sheet"), grip = byId("sheetGrip"), hot = byId("hotToggle");
    var phone = innerWidth < 900, expanded = mode !== "peek";
    byId("layersBtn").setAttribute("aria-expanded", String(layers));
    document.body.classList.toggle("layers-open", layers);
    if (panel) panel.hidden = !layers;
    if (!sheet || !grip || !hot) {
      if (!observer) {
        observer = new MutationObserver(paint);
        observer.observe(document.body, { childList:true, subtree:true });
      }
      return;
    }
    if (observer) { observer.disconnect(); observer = null; }
    if (layers && !notice) {
      notice = document.createElement("p");
      notice.className = "fine";
      notice.setAttribute("role", "status");
      notice.textContent = "Layer switches are loading. Search is available.";
      panel.querySelector(".ly-body").prepend(notice);
      panel.querySelectorAll("input:enabled, button:enabled:not(#layersClose)").forEach(function (el) {
        paused.push(el);
        el.disabled = true;
      });
    }
    sheet.classList.toggle("half", phone && mode === "half");
    sheet.classList.toggle("open", phone && mode === "full");
    sheet.classList.toggle("desk-collapsed", !phone && !expanded);
    sheet.classList.toggle("desk-open", !phone && expanded);
    document.body.classList.toggle("hot-open", !phone && expanded);
    grip.setAttribute("aria-expanded", String(phone && expanded));
    grip.setAttribute("aria-label", mode === "half" ? "Expand sheet" : mode === "full" ? "Collapse sheet" : "Show more");
    hot.setAttribute("aria-expanded", String(!phone && expanded));
    hot.setAttribute("aria-label", (!phone && expanded ? "Hide" : "Show") + " typical runs & patterns");
  }
  function click(e) {
    var button = e.target.closest("button");
    if (!button) return;
    if (button.id === "layersBtn" || button.id === "layersClose") {
      layers = button.id === "layersBtn" && !layers;
      mode = "peek";
      paint();
      var focus = byId(layers ? "layersClose" : "layersBtn");
      if (focus) focus.focus({ preventScroll:true });
    } else if (button.id === "sheetGrip" || button.id === "hotToggle") {
      layers = false;
      if (button.id === "hotToggle") mode = mode === "peek" ? "full" : "peek";
      else mode = mode === "peek" ? "half" : mode === "half" ? "full" : "peek";
      paint();
    }
  }
  function escape(e) {
    if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
    var search = byId("searchWait");
    if (search && search.hidePopover && search.matches(":popover-open")) {
      e.preventDefault();
      search.hidePopover();
      byId("searchBtn").focus({ preventScroll:true });
      return;
    }
    if (!layers && mode === "peek") return;
    e.preventDefault();
    var focus = byId(layers ? "layersBtn" : innerWidth < 900 ? "sheetGrip" : "hotToggle");
    layers = false;
    mode = "peek";
    paint();
    if (focus) focus.focus({ preventScroll:true });
  }
  document.addEventListener("click", click);
  document.addEventListener("keydown", escape, true);
  window.takeSalishPanels = function () {
    document.removeEventListener("click", click);
    document.removeEventListener("keydown", escape, true);
    if (observer) observer.disconnect();
    if (notice) notice.remove();
    paused.forEach(function (el) { el.disabled = false; });
    delete window.takeSalishPanels;
    return { layers:layers, mode:mode };
  };
})();

// Independent first paint. Only public, build-time records enter the preview.
(function () {
  "use strict";
  var data = window.SalishPreview, wait = document.getElementById("searchWait");
  if (!data || !wait || !wait.showPopover) return;
  var rows = data[0], coast = data[1], anchors = data[2], input = wait.querySelector("input");
  var lakes = window.SalishLakeTrips;
  var trips = lakes ? lakes.points().map(function (p) {
    var parent = lakes.find(p.lake);
    var sub = p.id === p.lake ? "Lake · fishing and camping" : (p.role === "Park entrance" ? "Camping · " : "") + p.role + " · " + parent.name;
    return Object.freeze([p.id,p.name,"lake-trip",sub,"lake",p.lat,p.lon]);
  }) : [];
  var towns = (window.SalishTowns || []).map(function (t) {
    return Object.freeze([t[0].toLowerCase(),t[0],"town",null,"town",t[1],t[2]]);
  });
  var status = document.getElementById("searchStatus"), results = document.createElement("div");
  var badge = document.createElement("div"), canvas = document.createElement("canvas");
  var ctx = canvas.getContext("2d"), pending, handoff, failTimer, returnFocus = null, offline = false, ready = false;
  var active = [], account = window.SalishIntent, engineMap;
  var activity = account ? account.read().plan.activity : "all";
  var pinTypes = {all:null, rivers:["water"], shore:["pier","beach"], clam:["beach"],
    crab:["launch","pier"], boat:["hole","launch"]};
  var polygons = coast.map(function (p) {
    return p.map(function (r) {
      return r.map(function (v) { return [v[0] / 1000 - 123, v[1] / 1000 + 48]; });
    });
  });

  function hasPins() {
    if (!engineMap) return active.length > 0;
    var box = document.getElementById("wLayer");
    if (box && box.checked && document.querySelector(".wpill[data-water]")) return true;
    if (trips.length && document.querySelector(".lt-pin:not([hidden])")) return true;
    return ["hs-hit","pl-launch-hit","pl-beach-hit","pl-pier-hit"].some(function (id) {
      return engineMap.getLayer(id) && engineMap.getLayoutProperty(id, "visibility") !== "none";
    });
  }
  var CORE_PUGET_BOUNDS = [[-122.98, 47.20], [-122.33, 48.64]];
  function coreCamera(width) {
    return { center: [-122.46, 47.80], zoom: width < 900 ? 8.6 : 9.25, bounds: CORE_PUGET_BOUNDS };
  }
  var WA_BOUNDS_FALLBACK = [[-124.85, 45.54], [-116.91, 49.00]];
  function isPlainWaOverview() {
    try {
      var q = new URLSearchParams(String(location.search || "").replace(/^\?/, ""));
      // First-visit default opens on core Puget Sound holes; Washington overview is explicit (?overview=wa).
      var ov = q.getAll("overview");
      return ov.length === 1 && ov[0] === "wa";
    } catch (e) { return false; }
  }
  var plainOverviewStart = isPlainWaOverview();
  function updateBadge() {
    var text = "";
    if (pending) text = pending[2] === "region"
      ? pending[1] + " · Opening region"
      : pending[1] + " · " + (pending[2] === "town" ? "Map" : pending[2] === "water" ? "Water details" : "Spot details") + " loading";
    else if (offline) {
      text = "Basemap offline";
      if (hasPins()) text += " · pins active";
    } else if (!ready && plainOverviewStart) text = "Washington overview · Pick a region";
    if (badge.textContent !== text) badge.textContent = text;
    badge.hidden = !text;
  }
  badge.id = "mapStatus";
  badge.setAttribute("role", "status");
  badge.setAttribute("aria-live", "polite");
  badge.style.cssText = "position:fixed;left:50%;top:calc(var(--safe-t,0px) + 100px);transform:translateX(-50%);z-index:3;background:var(--card);color:var(--text);padding:6px 10px;border-radius:10px;font-size:12px;pointer-events:none;text-align:center;width:max-content;max-width:90vw";
  document.body.appendChild(badge);

  function restoreFocus(preferred) {
    var card = document.getElementById("card");
    var active = document.activeElement;
    if (card && !card.hidden && card.contains && active && card.contains(active)) return;
    var candidates = [preferred, document.getElementById("searchBtn"), document.getElementById("layersBtn")];
    for (var i = 0; i < candidates.length; i++) {
      var el = candidates[i];
      if (!el || el === document.body || el.isConnected === false || el.hidden || el.disabled || typeof el.focus !== "function") continue;
      if (wait && wait.contains && wait.contains(el) && !(wait.matches && wait.matches(":popover-open"))) continue;
      try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
      return;
    }
  }
  function cancel() { pending = null; clearTimeout(handoff); clearTimeout(failTimer); failTimer = null; updateBadge(); }
  function open(row) {
    if (!row || (row[2] === "town" && !towns.includes(row))) return;
    if (window.SalishOverview && typeof window.SalishOverview.cancelPending === "function") {
      window.SalishOverview.cancelPending();
    }
    var wasSearchOpen = !!(wait.isConnected && wait.matches(":popover-open"));
    var activeEl = document.activeElement;
    returnFocus = wasSearchOpen
      ? document.getElementById("searchBtn")
      : (activeEl && activeEl !== document.body ? activeEl : document.getElementById("searchBtn"));
    if (wasSearchOpen) wait.hidePopover();
    cancel();
    pending = row;
    updateBadge();
    var deadline = Date.now() + 20000;
    function current() { return pending === row; }
    function commitNavigationTarget(target) {
      var ov = window.SalishOverview;
      if (!ov) return;
      if (ov.isActive && ov.isActive() && ov.exit) {
        ov.exit("search", target);
      } else if (typeof ov.setTarget === "function") {
        ov.setTarget(target);
      } else if (typeof ov.clearTarget === "function") {
        ov.clearTarget();
      }
    }
    function failed() {
      if (!current()) return;
      var ret = returnFocus;
      returnFocus = null;
      cancel();
      badge.hidden = false;
      badge.textContent = "Details unavailable. Try searching again.";
      failTimer = setTimeout(function () { failTimer = null; updateBadge(); }, 4000);
      restoreFocus(ret);
    }
    function attempt() {
      if (!current()) return;
      if (Date.now() >= deadline) return failed();
      var W = window.SalishWaters, H = window.SalishHotspots, P = window.SalishPlaces;
      if (row[2] === "region") {
        var ov = window.SalishOverview;
        if (!ready || !ov || typeof ov.pickRegion !== "function") {
          handoff = setTimeout(attempt, 75);
          return;
        }
        var picked = false;
        try {
          picked = ov.pickRegion(row[0]) === true;
        } catch (err) {
          picked = false;
        }
        if (!current()) return;
        if (picked) {
          returnFocus = null;
          cancel();
        } else {
          failed();
        }
        return;
      }
      if (row[2] === "lake-trip") {
        if (!ready) { handoff = setTimeout(attempt, 75); return; }
        if (!trips.includes(row) || !lakes.open(row[0])) return failed();
        returnFocus = null;
        cancel();
        return;
      }
      if (row[2] === "town") {
        if (!ready || document.readyState === "loading") { handoff = setTimeout(attempt, 75); return; }
        returnFocus = null;
        cancel();
        if (account) account.activity(account.read().plan.activity);
        engineMap.jumpTo({center:[row[6],row[5]], zoom:11});
        commitNavigationTarget({ lat: row[5], lon: row[6], name: row[1], kind: "town", is_marine: row[6] <= -122.0 });
        window.dispatchEvent(new CustomEvent("salish:town", {detail:{name:row[1],lat:row[5],lon:row[6]}}));
        return;
      }
      if (window.SalishFetch && (ready || row[2] === "water")) window.SalishFetch.needDetails();
      if (ready && row[2] === "water" && W) {
        W.ready.then(function (d) {
          if (!current()) return;
          var matched = d && W.waters().find(function (w) { return w.id === row[0]; });
          if (!matched) return failed();
          var wLat = Number.isFinite(matched.lat) ? matched.lat : row[5];
          var wLon = Number.isFinite(matched.lon) ? matched.lon : row[6];
          returnFocus = null;
          cancel();
          if (engineMap && Number.isFinite(wLat) && Number.isFinite(wLon) && typeof engineMap.jumpTo === "function") {
            engineMap.jumpTo({ center: [wLon, wLat], zoom: 11 });
          }
          commitNavigationTarget({ lat: wLat, lon: wLon, name: row[1], kind: "water", is_marine: false });
          W.openWater(row[0]);
        }, failed);
      } else if (ready && row[2] === "hole" && H) {
        if (typeof H.open !== "function") return failed();
        var opened;
        try {
          opened = H.open(row[0], current);
        } catch (err) {
          return failed();
        }
        Promise.resolve(opened).then(function (shown) {
          if (!current()) return;
          if (shown === true) {
            returnFocus = null;
            cancel();
            commitNavigationTarget({ lat: row[5], lon: row[6], name: row[1], kind: "hole", is_marine: true });
          } else {
            failed();
          }
        }, failed);
      } else if (ready && row[2] === "place" && P) {
        if (typeof P.openById !== "function") return failed();
        var pOpened;
        try {
          pOpened = P.openById(row[0]);
        } catch (err) {
          return failed();
        }
        if (pOpened && typeof pOpened.then === "function") {
          pOpened.then(function (shown) {
            if (!current()) return;
            if (shown) {
              returnFocus = null;
              cancel();
              commitNavigationTarget({ lat: row[5], lon: row[6], name: row[1], kind: "place", is_marine: row[6] <= -122.0 });
            } else {
              failed();
            }
          }, failed);
        } else if (pOpened === false || pOpened === null) {
          return failed();
        } else {
          returnFocus = null;
          cancel();
          commitNavigationTarget({ lat: row[5], lon: row[6], name: row[1], kind: "place", is_marine: row[6] <= -122.0 });
        }
      } else handoff = setTimeout(attempt, 75);
    }
    attempt();
  }
  ["pagehide","pointerdown","touchstart","wheel","popstate","salish:activity","salish:card","keydown"].forEach(function (k) {
    window.addEventListener(k, function (e) {
      if (!pending) return;
      var ret = returnFocus;
      returnFocus = null;
      cancel();
      if (k === "keydown" && e && e.key === "Escape") restoreFocus(ret);
    }, true);
  });

  function search(q) {
    var key = q.trim().toLowerCase();
    if (!key) return [];
    var terms = key.split(/\s+/);
    function rank(row) {
      var i = row[1].toLowerCase().indexOf(key);
      return i === -1 ? Infinity : i;
    }
    return towns.concat(rows, anchors, trips).filter(function (r) {
      var name = (r[1] + (r[2] === "lake-trip" ? " " + r[3] : "")).toLowerCase();
      return terms.every(function (term) { return name.includes(term); });
    }).sort(function (a, b) { return rank(a) - rank(b); });
  }
  function openTown(name) {
    var row = towns.find(function (t) { return t[0] === String(name).trim().toLowerCase(); });
    if (!row) return false;
    open(row);
    return true;
  }
  function render() {
    results.textContent = "";
    var found = search(input.value).slice(0, 6);
    status.textContent = found.length ? "More results loading" : "Loading search results.";
    found.forEach(function (row) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ds-item";
      b.textContent = row[1] + (row[2] === "town" ? " · WA" : row[2] === "lake-trip" ? " · " + row[3] : "");
      b.addEventListener("click", function () { open(row); });
      results.appendChild(b);
    });
  }
  results.style.cssText = "max-height:45vh;overflow:auto";
  wait.insertBefore(results, status);
  input.addEventListener("input", render);
  input.addEventListener("keydown", function (e) {
    if (!e.isComposing && e.key === "Enter" && results.firstChild) {
      e.preventDefault();
      results.firstChild.click();
    }
  });
  wait.addEventListener("beforetoggle", function (e) {
    if (e.newState !== "closed") return;
    results.textContent = "";
    input.value = "";
    // A visitor can dismiss a #search link before nav.js has even parsed.
    // Consume just that fragment, so its later deep-link fallback stays closed.
    if (location.hash === "#search" && !window.SalishSearch) {
      try { history.replaceState(history.state, "", location.pathname + location.search); } catch (err) { /* private mode */ }
    }
  });
  if (input.value) render();
  if (location.hash === "#search" && !wait.matches(":popover-open")) wait.showPopover();

  // Project the simplified WDFW marine-area polygons and the actual public centres
  // into a single regional or WA statewide overview until the full map can pan and zoom.
  function draw() {
    if (ready || !ctx) return;
    var w = innerWidth, h = innerHeight, ratio = Math.min(1, 2160 / w);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.scale(ratio, ratio);
    var x, y;
    if (plainOverviewStart) {
      var wb = (window.SalishStatewide && window.SalishStatewide.WA_BOUNDS) || WA_BOUNDS_FALLBACK;
      var lonMin = wb[0][0], latMin = wb[0][1], lonMax = wb[1][0], latMax = wb[1][1];
      var lonMid = (lonMin + lonMax) / 2, latMid = (latMin + latMax) / 2;
      var lonSpan = Math.max(1, lonMax - lonMin), latSpan = Math.max(1, latMax - latMin);
      var waScale = Math.min(Math.max(80, w - 32) / lonSpan, Math.max(100, h - 190) / (latSpan / 0.67));
      x = function (lon) { return w / 2 + (lon - lonMid) * waScale; };
      y = function (lat) { return h / 2 + 12 - (lat - latMid) * waScale / 0.67; };
    } else {
      // Project preview pins at MapLibre's world size. Handing the chart
      // over to WebGL should not move the same hole across the screen.
      var view = coreCamera(w), world = 512 * Math.pow(2, view.zoom);
      var northing = function (lat) { return Math.asinh(Math.tan(lat * Math.PI / 180)); };
      var mid = northing(view.center[1]);
      x = function (lon) { return w / 2 + (lon - view.center[0]) * world / 360; };
      y = function (lat) { return h / 2 + (mid - northing(lat)) * world / (2 * Math.PI); };
    }
    var light = document.documentElement.dataset.theme === "light";
    ctx.fillStyle = light ? "#EFE6D0" : "#0A1A17";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = light ? "#B9D3CE" : "#10333A";
    ctx.strokeStyle = light ? "#5D948F" : "#244740";
    polygons.forEach(function (p) {
      ctx.beginPath();
      p.forEach(function (ring) {
        ring.forEach(function (v, i) { if (i) ctx.lineTo(x(v[0]), y(v[1])); else ctx.moveTo(x(v[0]), y(v[1])); });
        ctx.closePath();
      });
      ctx.fill("evenodd"); ctx.stroke();
    });
    active = [];
    var previewRows = plainOverviewStart
      ? (window.SalishStatewide && Array.isArray(window.SalishStatewide.REGIONS) && window.SalishStatewide.REGIONS.length
          ? window.SalishStatewide.REGIONS.map(function (rg) {
              return [rg.id, rg.name, "region", null, rg.id, rg.anchor[1], rg.anchor[0]];
            })
          : [])
      : rows.concat(anchors);
    previewRows.forEach(function (r) {
      var kinds = plainOverviewStart ? null : pinTypes[activity];
      var planWater = !plainOverviewStart && account ? account.read().plan.water : null;
      if (planWater === "salt" && r[2] === "water") return;
      if (planWater === "fresh" && r[2] !== "water") return;
      if (kinds && !kinds.includes(r[2] === "place" ? r[4] : r[2])) return;
      if (!Number.isFinite(r[5]) || !Number.isFinite(r[6])) return;
      var a = x(r[6]), b = y(r[5]);
      if (a < 8 || a > w - 8 || b < 96 || b > h - 80) return;
      var isHole = r[2] === "hole", isPlace = r[2] === "place";
      ctx.beginPath();
      if (isHole) {
        ctx.fillStyle = light ? "#F8F3E6" : "#0A1A17";
        ctx.strokeStyle = light ? "#C9A441" : "#D9B44A";
        ctx.lineWidth = 2.2;
        ctx.arc(a, b, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      } else if (isPlace) {
        ctx.fillStyle = light ? "#5B6B65" : "#8FA39E";
        ctx.strokeStyle = light ? "#F8F3E6" : "#0A1A17";
        ctx.lineWidth = 1;
        ctx.arc(a, b, 3.5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = light ? "#F8F3E6" : "#0A1A17";
        ctx.strokeStyle = light ? "#1F7F78" : "#6CC9BD";
        ctx.lineWidth = 2;
        ctx.arc(a, b, 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      }
      active.push([a,b,r]);
    });
    updateBadge();
  }
  function engine(map) {
    if (ready) return;
    ready = true;
    engineMap = map;
    window.removeEventListener("resize", draw);
    canvas.remove();
    updateBadge();
    function sync() { if (offline && !pending) updateBadge(); }
    map.on("styledata", sync);
    map.on("idle", sync);
    function cancelOnGesture(e) {
      if (!pending || !e || !e.originalEvent) return;
      returnFocus = null;
      cancel();
    }
    map.on("dragstart", cancelOnGesture);
    map.on("zoomstart", cancelOnGesture);
    var watch = new MutationObserver(sync);
    watch.observe(map.getCanvasContainer(), {childList:true});
    var layersEl = document.getElementById("layers");
    if (layersEl) layersEl.addEventListener("change", sync);
    function state(on) {
      if (on === offline) return;
      offline = on;
      if (on && !map.getSource("st-overview")) {
        map.addSource("st-overview", {type:"geojson", attribution:"Regional overview: WDFW", data:{
          type:"Feature",properties:{},geometry:{type:"MultiPolygon",coordinates:polygons}
        }});
        map.addLayer({id:"st-overview",source:"st-overview",type:"fill",maxzoom:11,
          paint:{"fill-color":map.getPaintProperty("water","fill-color")}}, "water");
      } else if (!on && map.getSource("st-overview")) {
        map.removeLayer("st-overview");
        map.removeSource("st-overview");
      }
      updateBadge();
    }
    return state;
  }
  window.SalishStart = {search:search, open:open, openTown:openTown, engine:engine, coreCamera:coreCamera};
  if (window.fetchOnce) window.fetchOnce("./data/boot.json").then(function (boot) {
    if (Array.isArray(boot.search) && boot.search.length && boot.search.every(function (r) {
      return Array.isArray(r) && r.length === 7 && typeof r[1] === "string" && ["hole","water"].includes(r[2]);
    })) {
      // A cached boot snapshot can predate this build's new public waters.
      var ids = new Set(boot.search.map(function (r) { return r[2] + ":" + r[0]; }));
      if (rows.every(function (r) { return ids.has(r[2] + ":" + r[0]); })) rows = boot.search;
    }
    if (!ready) draw();
    if (input.isConnected && input.value) render();
    updateBadge();
  }).catch(function () {});
  if (!ctx) return;
  canvas.id = "mapOverview";
  canvas.setAttribute("aria-label", plainOverviewStart ? "Washington overview. Pick a region or use Search." : "Puget Sound fishing chart. Drag to pan, pinch or scroll to zoom, or use Search.");
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:1";
  canvas.addEventListener("click", function (e) {
    var best, dist = 22;
    active.forEach(function (a) {
      var d = Math.hypot(e.clientX - a[0], e.clientY - a[1]);
      if (d < dist) { dist = d; best = a[2]; }
    });
    if (best) open(best);
  });
  document.body.appendChild(canvas);
  window.addEventListener("resize", draw);
  draw();
  if (active.length) {
    window.SalishReady = true;
    window.dispatchEvent(new Event("salish:ready"));
  }
})();
