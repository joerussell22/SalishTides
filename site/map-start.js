// Independent first paint. Only public, build-time records enter the preview.
(function () {
  "use strict";
  var data = window.SalishPreview, wait = document.getElementById("searchWait");
  if (!data || !wait || !wait.showPopover) return;
  var rows = data[0], coast = data[1], anchors = data[2], input = wait.querySelector("input");
  var towns = (window.SalishTowns || []).map(function (t) {
    return Object.freeze([t[0].toLowerCase(),t[0],"town",null,"town",t[1],t[2]]);
  });
  var status = document.getElementById("searchStatus"), results = document.createElement("div");
  var badge = document.createElement("div"), canvas = document.createElement("canvas");
  var ctx = canvas.getContext("2d"), pending, handoff, offline = false, ready = false;
  var active = [], freshUntil = 0, account = window.SalishIntent, engineMap;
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
    return ["hs-hit","pl-launch-hit","pl-beach-hit","pl-pier-hit"].some(function (id) {
      return engineMap.getLayer(id) && engineMap.getLayoutProperty(id, "visibility") !== "none";
    });
  }
  function updateBadge() {
    var text = "";
    if (pending) text = pending[1] + " · " + (pending[2] === "town" ? "Map" : pending[2] === "water" ? "Water details" : "Spot details") + " loading";
    else if (offline) {
      text = "Basemap offline";
      if (hasPins()) text += freshUntil > Date.now() ? " - pins & tide data active" : " - pins active";
    } else if (!ready) text = "WDFW regional overview · Planning only";
    if (badge.textContent !== text) badge.textContent = text;
    badge.hidden = !text;
  }
  badge.id = "mapStatus";
  badge.setAttribute("role", "status");
  badge.style.cssText = "position:fixed;left:50%;top:calc(var(--safe-t,0px) + 100px);transform:translateX(-50%);z-index:3;background:var(--card);color:var(--text);padding:6px 10px;border-radius:10px;font-size:12px;pointer-events:none;text-align:center;width:max-content;max-width:90vw";
  document.body.appendChild(badge);

  function cancel() { pending = null; clearTimeout(handoff); updateBadge(); }
  function open(row) {
    if (!row || (row[2] === "town" && !towns.includes(row))) return;
    if (wait.isConnected && wait.matches(":popover-open")) wait.hidePopover();
    cancel();
    pending = row;
    updateBadge();
    var deadline = Date.now() + 20000;
    function current() { return pending === row; }
    function failed() {
      if (!current()) return;
      cancel();
      badge.hidden = false;
      badge.textContent = "Details unavailable. Try searching again.";
      setTimeout(updateBadge, 4000);
    }
    function attempt() {
      if (!current()) return;
      if (Date.now() >= deadline) return failed();
      var W = window.SalishWaters, H = window.SalishHotspots, P = window.SalishPlaces;
      if (row[2] === "town") {
        if (!ready || document.readyState === "loading") { handoff = setTimeout(attempt, 75); return; }
        cancel();
        if (account) account.activity(account.read().plan.activity);
        engineMap.jumpTo({center:[row[6],row[5]], zoom:11});
        window.dispatchEvent(new CustomEvent("salish:town", {detail:{name:row[1],lat:row[5],lon:row[6]}}));
        return;
      }
      if (window.SalishFetch && (ready || row[2] === "water")) window.SalishFetch.needDetails();
      if (ready && row[2] === "water" && W) {
        W.ready.then(function (d) {
          if (!current()) return;
          if (!d || !W.waters().some(function (w) { return w.id === row[0]; })) return failed();
          cancel();
          W.openWater(row[0]);
        }, failed);
      } else if (ready && row[2] === "hole" && H) H.open(row[0], current).catch(failed);
      else if (ready && row[2] === "place" && P) { cancel(); P.openById(row[0]); }
      else handoff = setTimeout(attempt, 75);
    }
    attempt();
  }
  ["pagehide","pointerdown","popstate","salish:activity","salish:card","keydown"].forEach(function (k) {
    window.addEventListener(k, function () { if (pending) cancel(); }, true);
  });

  function search(q) {
    var key = q.trim().toLowerCase();
    if (!key) return [];
    return towns.concat(rows, anchors).filter(function (r) { return r[1].toLowerCase().includes(key); })
      .sort(function (a, b) { return a[1].toLowerCase().indexOf(key) - b[1].toLowerCase().indexOf(key); });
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
      b.textContent = row[1] + (row[2] === "town" ? " · WA" : "");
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
  wait.addEventListener("beforetoggle", function (e) { if (e.newState === "closed") results.textContent = ""; });
  if (input.value) render();
  if (location.hash === "#search" && !wait.matches(":popover-open")) wait.showPopover();

  // Project the simplified WDFW marine-area polygons and the actual public centres
  // into a single regional overview until the full map can pan and zoom.
  function draw() {
    if (ready || !ctx) return;
    var w = innerWidth, h = innerHeight, ratio = Math.min(1, 2160 / w);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.scale(ratio, ratio);
    var scale = Math.min(w / 2.8, (h - 175) / 4.7);
    function x(lon) { return w / 2 + (lon + 122.65) * scale; }
    function y(lat) { return h / 2 + 24 - (lat - 47.85) * scale / .67; }
    var light = document.documentElement.dataset.theme === "light";
    ctx.fillStyle = light ? "#CECBB8" : "#121A24";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = light ? "#35636E" : "#070D14";
    ctx.strokeStyle = light ? "#223F44" : "#26384D";
    polygons.forEach(function (p) {
      ctx.beginPath();
      p.forEach(function (ring) {
        ring.forEach(function (v, i) { if (i) ctx.lineTo(x(v[0]), y(v[1])); else ctx.moveTo(x(v[0]), y(v[1])); });
        ctx.closePath();
      });
      ctx.fill("evenodd"); ctx.stroke();
    });
    active = [];
    rows.concat(anchors).forEach(function (r) {
      var kinds = pinTypes[activity];
      if (kinds && !kinds.includes(r[2] === "place" ? r[4] : r[2])) return;
      if (!Number.isFinite(r[5]) || !Number.isFinite(r[6])) return;
      var a = x(r[6]), b = y(r[5]);
      if (a < 8 || a > w - 8 || b < 96 || b > h - 80) return;
      ctx.beginPath();
      ctx.fillStyle = light ? "#F8FAFC" : "#46D7C9";
      ctx.arc(a, b, 5, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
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
    var watch = new MutationObserver(sync);
    watch.observe(map.getCanvasContainer(), {childList:true});
    document.getElementById("layers").addEventListener("change", sync);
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
  window.SalishStart = {search:search, open:open, openTown:openTown, engine:engine};
  if (window.fetchOnce) window.fetchOnce("./data/boot.json").then(function (boot) {
    if (Array.isArray(boot.search) && boot.search.length && boot.search.every(function (r) {
      return Array.isArray(r) && r.length === 7 && typeof r[1] === "string" && ["hole","water"].includes(r[2]);
    })) rows = boot.search;
    var t = Date.parse(boot.as_of_iso || boot.as_of_utc || boot.generated_utc);
    var tide = boot.tide;
    if (tide && tide.status === "ok" && t <= Date.now() && [tide.next_high,tide.next_low].every(function (e) {
      return e && Number.isFinite(e.height_ft_mllw) && Date.parse(e.time_utc) > Date.now();
    })) {
      freshUntil = Math.min(t + 7200000, Date.parse(tide.next_high.time_utc), Date.parse(tide.next_low.time_utc));
      if (freshUntil > Date.now()) setTimeout(updateBadge, freshUntil - Date.now() + 1);
    }
    if (!ready) draw();
    if (input.isConnected && input.value) render();
    updateBadge();
  }).catch(function () {});
  if (!ctx) return;
  canvas.id = "mapOverview";
  canvas.setAttribute("aria-label", "Regional overview. Use Search for the list of public spots and waters.");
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
