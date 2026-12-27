// The stateless trip plan (Master Design 4.3, 7.2): ?mode=&target=&month=&area=&skill= is the whole state. Nothing is stored
// or sent; the link is the plan. Every page reads it here, links to Home, the live map and the Field Book carry it along, and the
// map opens on it. Unknown values are dropped, never guessed.
// window.SalishPlan = { get, set, href, parse, serialize, OPTIONS }; set() fires "salish:plan" {detail: plan}.
(function () {
  "use strict";
  var MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var OPTIONS = {
    mode: ["shore", "pier", "boat", "clam-beach"],
    target: ["salmon", "coho", "chinook", "shellfish", "crab", "steelhead", "lake-trout", "walleye"],
    month: MON,
    skill: ["first-day", "weekend", "seasoned", "pro"]
  };
  var KEYS = ["mode", "target", "month", "area", "skill"], DEFAULT_SKILL = "weekend";
  var PAGES = { "": 1, index: 1, map: 1, book: 1 };

  function clean(key, v) {
    v = String(v == null ? "" : v).trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (key === "month") {
      if (/^(0?[1-9]|1[0-2])$/.test(v)) return MON[+v - 1];
      return /^[a-z]{3,9}$/.test(v) && MON.indexOf(v.slice(0, 3)) >= 0 ? v.slice(0, 3) : "";
    }
    if (key === "area") return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 40 ? v : ""; // a WDFW Marine Area number or a place name
    return OPTIONS[key].indexOf(v) >= 0 ? v : "";
  }
  // skill always has a value: the product default is Weekend Warrior when the link does not say.
  function parse(search) {
    var q = new URLSearchParams(search || ""), p = {};
    KEYS.forEach(function (k) { p[k] = clean(k, q.get(k)); });
    p.skill = p.skill || DEFAULT_SKILL;
    return p;
  }
  // The plan written over a query string. Other parameters stay; the default skill is left out.
  function serialize(plan, search) {
    var q = new URLSearchParams(search || "");
    KEYS.forEach(function (k) {
      var v = clean(k, plan && plan[k]);
      if (v && !(k === "skill" && v === DEFAULT_SKILL)) q.set(k, v); else q.delete(k);
    });
    var s = q.toString();
    return s ? "?" + s : "";
  }
  var api = window.SalishPlan = { OPTIONS: OPTIONS, parse: parse, serialize: serialize };
  if (!window.document) return;

  var plan = parse(location.search), base = new URL("./", location.href);
  function pageOf(url) { // "" (Home), "map", "book"..., or null when the link leaves this folder
    if (url.origin !== base.origin || url.pathname.indexOf(base.pathname) !== 0) return null;
    return url.pathname.slice(base.pathname.length).replace(/\.html$/, "");
  }
  function href(to) {
    var u = new URL(to || "./", location.href);
    return u.pathname + serialize(plan, u.search) + u.hash;
  }
  function carry() {
    document.querySelectorAll("a[href]").forEach(function (a) {
      var raw = a.getAttribute("href");
      if (raw.charAt(0) !== "#" && PAGES[pageOf(new URL(raw, location.href))]) a.setAttribute("href", href(raw));
    });
  }
  api.get = function () { return Object.assign({}, plan); };
  api.href = href;
  api.set = function (change) {
    plan = parse(serialize(Object.assign({}, plan, change)));
    history.replaceState(history.state, "", location.pathname + serialize(plan, location.search) + location.hash);
    carry();
    window.dispatchEvent(new CustomEvent("salish:plan", { detail: api.get() }));
  };

  // ---- the live map opens on the plan ----
  var SALMON = ["chinook", "coho", "pink", "chum", "sockeye"];
  var FISH = { salmon: SALMON, coho: ["coho"], chinook: ["chinook"] };
  // The Layers switches a target turns on (it never turns one off). ?mode= is map-modes.js's: it sets the activity and its layers.
  var BEACH = '[data-place="beach"]', DOH = "#shLayer", FRESH = "#wLayer";
  var BOXES = { shellfish: [BEACH, DOH], steelhead: [FRESH], "lake-trout": [FRESH], walleye: [FRESH] };
  function json(url) { return window.fetchOnce ? window.fetchOnce(url) : fetch(url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  // A numbered WDFW Marine Area opens on its official outline. A named water is app.js's (SalishArea): it centres and pins it.
  function goToArea(map) {
    var untouched = window.SalishArea.opening(map);
    return json("./data/marine_areas.geojson").then(function (fc) {
      var f = fc.features.filter(function (x) { return x.properties.area === plan.area; })[0], b = [180, 90, -180, -90];
      if (!untouched() || !f) return;
      (function walk(c) {
        if (typeof c[0] !== "number") return c.forEach(walk);
        b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])];
      })(f.geometry.coordinates);
      map.fitBounds(b, { padding: 60, duration: 0 });
    }).catch(function () { untouched(); /* offline: the map keeps its default view */ });
  }
  function keepSaved(keys, fn) { // a shared link changes this visit, never the picks and layers this person saved
    var was = keys.map(function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } });
    fn();
    keys.forEach(function (k, i) { try { if (was[i] == null) localStorage.removeItem(k); else localStorage.setItem(k, was[i]); } catch (e) { /* private mode */ } });
  }
  function saved(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function real(p) { return !!p && typeof p.lat === "number" && typeof p.lon === "number" && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180; }
  function openWaypoint(map, id) { // #wp=<id>: one of this device's own pins, from My Water. The link holds the id, never the place
    try { id = decodeURIComponent(id); } catch (e) { return; }
    var list = saved("st-waypoints"), w = (Array.isArray(list) ? list : []).filter(function (x) { return real(x) && x.id === id; })[0], tries = 0;
    if (!w) return;
    map.jumpTo({ center: [w.lon, w.lat], zoom: 12 });
    var untouched = window.SalishArea.opening(map);
    function show() { // its card waits for the add-ons, and stays shut if the visitor has gone elsewhere by then
      if (!window.SalishWaypoints && ++tries < 100) { setTimeout(show, 100); return; }
      var W = window.SalishWaypoints, own = W && W.list().filter(function (x) { return x.id === id; })[0]; // the map's copy: rename and remove act on it
      if (untouched() && own) W.show(own.lat, own.lon, own);
    }
    if (window.SalishReady) show(); else window.addEventListener("salish:ready", show);
  }
  function aim(map) { // at once, before any lookup answers, so an exact link always wins
    var at = /^#map=([\d.]+)\/(-?[\d.]+)\/(-?[\d.]+)$/.exec(location.hash); // #map=zoom/lat/lon, as the Field Book links
    var wp = /^#wp=(.+)$/.exec(location.hash), home = saved("st_home_water"); // both set on My Water
    if (at && +at[2] >= 45 && +at[2] <= 50 && +at[3] >= -126 && +at[3] <= -116) map.jumpTo({ zoom: Math.min(17, Math.max(6, +at[1])), center: [+at[3], +at[2]] });
    else if (wp) openWaypoint(map, wp[1]);
    else if (/^\d{1,2}(-\d)?$/.test(plan.area)) goToArea(map);
    else if (!plan.area && real(home)) map.jumpTo({ center: [home.lon, home.lat] });
  }
  function openOnMap() {
    var fish = FISH[plan.target], boxes = BOXES[plan.target] || [], tries = 0;
    if (!fish && !boxes.length) return;
    (function go() { // the add-ons load after the map paints, and ?mode= sets its layers at load: give them up to 10 s
      if (document.readyState !== "complete" || !window.SalishSpecies || !window.SalishPlaces || !window.SalishOverlays || !document.getElementById("wLayer")) { if (++tries < 100) setTimeout(go, 100); return; }
      keepSaved(["st-species", "st-layers-v1"], function () {
        if (fish) window.SalishSpecies.setSelected(fish);
        boxes.forEach(function (k) {
          var box = document.querySelector("#layers input" + k);
          if (box && !box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); }
        });
      });
      // Picking other fish by hand moves the visit off the link's target, so the link stops claiming it.
      window.addEventListener("salish:species", function (e) {
        var ids = e.detail.ids, t = ids.length === 1 && FISH[ids[0]] ? ids[0] : ids.slice().sort().join() === SALMON.slice().sort().join() ? "salmon" : "";
        if (t !== plan.target) api.set({ target: t });
      });
    })();
  }
  // ---- the Field Book opens at the target's chapter, unless the link names one ----
  var CHAPTER = { salmon: "salt", coho: "salt", chinook: "salt", shellfish: "salt", crab: "salt", steelhead: "rivers", "lake-trout": "lakes", walleye: "lakes" };
  function start() {
    carry();
    var chapter = !location.hash && CHAPTER[plan.target] && document.getElementById("ch-" + CHAPTER[plan.target]);
    if (chapter) chapter.scrollIntoView();
    if (!document.getElementById("map") || !window.SalishMap) return;
    aim(window.SalishMap);
    if (window.SalishReady) openOnMap(); else window.addEventListener("salish:ready", openOnMap);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
