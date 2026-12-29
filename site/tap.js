// SalishTides "Tap, don't type" navigation & affordance engine (DESIGN.md §25.3, Issue #53).
// Anything that names a thing the app knows is one-tap:
//   - Place tags / names -> fitBounds to sourced Marine Area / footprint polygon
//     with cyan (#22D3EE) outline ~3 s (temporarily enabling Marine Area lines if off),
//     or flyTo official point (zoom ~12, cyan pulse ring 3 s).
//   - Parenthetical tags like "Marine Area 11 (Browns Point)" -> fit the area AND pulse the point.
//   - Fail closed: tags with no sourced geometry return null and stay plain text.
//   - Species names -> Fish guide; Rig/knot names -> rig drawing; Station names -> station card;
//     Dates/months -> SalishTime stepper; Launches -> Directions ↗; Rules -> exact WDFW URL ↗.
//   - "← Back to card" floating chip restores the card/sheet the user came from.
// Exports window.SalishTap.
(function () {
  "use strict";

  var CYAN = "#22D3EE";
  var CASING = "#020617";
  var FLASH_MS = 3000;
  var PIN_SVG = '<svg class="tap-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/></svg>';

  var MARINE_NAME_ALIASES = {
    "hood canal": "12",
    "south sound": "13",
    "south puget sound": "13",
    "admiralty inlet": "9",
    "san juan islands": "7",
    "san juans": "7",
    "sekiu": "5",
    "neah bay": "4",
    "westport": "2",
    "ilwaco": "1",
    "la push": "3",
    "willapa bay": "2-1",
    "grays harbor": "2-2",
    "deception pass": "8-1",
    "skagit bay": "8-1"
  };

  var WDFW_MA_URLS = {
    "1": "https://wdfw.wa.gov/fishing/locations/marine-areas/ilwaco",
    "2": "https://wdfw.wa.gov/fishing/locations/marine-areas/westport-ocean-shores",
    "2-1": "https://wdfw.wa.gov/fishing/locations/marine-areas/willapa-bay",
    "2-2": "https://wdfw.wa.gov/fishing/locations/marine-areas/grays-harbor",
    "3": "https://wdfw.wa.gov/fishing/locations/marine-areas/lapush",
    "4": "https://wdfw.wa.gov/fishing/locations/marine-areas/neah-bay",
    "5": "https://wdfw.wa.gov/fishing/locations/marine-areas/sekiu-pillar-point",
    "6": "https://wdfw.wa.gov/fishing/locations/marine-areas/east-juan-de-fuca-strait",
    "7": "https://wdfw.wa.gov/fishing/locations/marine-areas/san-juan-islands",
    "8-1": "https://wdfw.wa.gov/fishing/locations/marine-areas/deception-pass-hope-island-skagit-bay",
    "8-2": "https://wdfw.wa.gov/fishing/locations/marine-areas/ports-susan-gardner",
    "9": "https://wdfw.wa.gov/fishing/locations/marine-areas/admiralty-inlet",
    "10": "https://wdfw.wa.gov/fishing/locations/marine-areas/seattle-bremerton-area",
    "11": "https://wdfw.wa.gov/fishing/locations/marine-areas/tacoma-vashon-island",
    "12": "https://wdfw.wa.gov/fishing/locations/marine-areas/hood-canal",
    "13": "https://wdfw.wa.gov/fishing/locations/marine-areas/south-puget-sound"
  };

  var SPECIES_LABELS = {
    chinook: "Chinook", coho: "Coho", pink: "Pink", chum: "Chum", sockeye: "Sockeye",
    halibut: "Halibut", lingcod: "Lingcod", rockfish: "Rockfish", steelhead: "Steelhead",
    trout: "Trout", kokanee: "Kokanee", bass: "Bass", walleye: "Walleye", perch: "Perch"
  };

  var store = {
    ready: false,
    units: {},        // id -> unit object
    maFeatures: {},   // "10" -> GeoJSON Feature
    maBbox: {},       // "10" -> [[minLon, minLat], [maxLon, maxLat]]
    places: [],       // [{ name, norm, lon, lat, kind, marine_area }]
    hotspots: [],     // [{ id, name, norm, lon, lat, footprint, bbox, marine_area }]
    rigs: []          // [{ id, name, norm }]
  };

  var flashTimer = null;
  var pulseMarker = null;
  var pulseTimer = null;
  var backBtn = null;
  var backRestoreFn = null;
  var prevMarineState = null;
  var loadedVersion = 0;
  var lastDispatchedVersion = 0;
  var onlinePending = false;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[’']/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function safeHttps(u) {
    var s = String(u || "").trim();
    return /^https:\/\//i.test(s) ? s : "";
  }

  function bboxOfCoords(coords, box) {
    if (!Array.isArray(coords) || !coords.length) return box;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      if (coords[0] < box[0]) box[0] = coords[0];
      if (coords[1] < box[1]) box[1] = coords[1];
      if (coords[0] > box[2]) box[2] = coords[0];
      if (coords[1] > box[3]) box[3] = coords[1];
      return box;
    }
    for (var i = 0; i < coords.length; i++) bboxOfCoords(coords[i], box);
    return box;
  }

  function featureBbox(feat) {
    if (!feat || !feat.geometry || !feat.geometry.coordinates) return null;
    var b = bboxOfCoords(feat.geometry.coordinates, [Infinity, Infinity, -Infinity, -Infinity]);
    if (!isFinite(b[0])) return null;
    return [[b[0], b[1]], [b[2], b[3]]];
  }

  function isBadDoc(doc) {
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return true;
    if (doc.status === "unavailable" || doc.status === "error" || doc.error) return true;
    return false;
  }

  function ingestUnits(unitsDoc) {
    if (isBadDoc(unitsDoc) || !Array.isArray(unitsDoc.units)) return false;
    var next = {};
    var count = 0;
    unitsDoc.units.forEach(function (u) {
      if (u && u.id) {
        next[u.id] = u;
        count++;
      }
    });
    if (!count) return false;
    store.units = next;
    return true;
  }

  function ingestMa(maDoc) {
    if (isBadDoc(maDoc) || !Array.isArray(maDoc.features)) return false;
    var nextFeatures = {};
    var nextBbox = {};
    var count = 0;
    maDoc.features.forEach(function (f) {
      var area = f && f.properties && String(f.properties.area || "").trim();
      if (!area) return;
      var bb = featureBbox(f);
      if (!bb) return;
      nextFeatures[area] = f;
      nextBbox[area] = bb;
      count++;
    });
    if (!count) return false;
    store.maFeatures = nextFeatures;
    store.maBbox = nextBbox;
    return true;
  }

  function ingestPlaces(placesDoc) {
    if (isBadDoc(placesDoc) || !Array.isArray(placesDoc.features)) return false;
    var next = [];
    placesDoc.features.forEach(function (f) {
      var p = f && f.properties, c = f && f.geometry && f.geometry.coordinates;
      if (!p || !p.name || !Array.isArray(c) || c.length < 2) return;
      var lon = +c[0], lat = +c[1];
      if (!isFinite(lon) || !isFinite(lat)) return;
      next.push({
        name: p.name,
        norm: norm(p.name),
        lon: lon,
        lat: lat,
        kind: p.kind || "",
        marine_area: p.marine_area ? String(p.marine_area) : ""
      });
    });
    if (!next.length) return false;
    store.places = next;
    return true;
  }

  function ingestHotspots(hsDoc) {
    if (isBadDoc(hsDoc)) return false;
    var rawSpots = Array.isArray(hsDoc.spots) ? hsDoc.spots : (Array.isArray(hsDoc.hotspots) ? hsDoc.hotspots : null);
    if (!rawSpots) return false;
    var next = [];
    rawSpots.forEach(function (s) {
      if (!s || !s.name || s.lat == null || s.lon == null) return;
      var addH = function (x) {
        if (!x || !x.name || x.lat == null || x.lon == null) return;
        var lon = +x.lon, lat = +x.lat;
        if (!isFinite(lon) || !isFinite(lat)) return;
        var bb = x.footprint && x.footprint.coordinates
          ? featureBbox({ geometry: x.footprint })
          : null;
        next.push({
          id: x.spot_id || s.spot_id,
          name: x.name,
          norm: norm(x.name),
          lon: lon,
          lat: lat,
          footprint: x.footprint || null,
          bbox: bb,
          marine_area: x.marine_area || s.marine_area || ""
        });
      };
      addH(s);
      (s.sub_holes || []).forEach(addH);
    });
    if (!next.length) return false;
    store.hotspots = next;
    return true;
  }

  function ingestRigs(rigsDoc) {
    if (isBadDoc(rigsDoc) || !Array.isArray(rigsDoc.items)) return false;
    var next = [];
    rigsDoc.items.forEach(function (it) {
      if (!it || !it.id || !it.name) return;
      next.push({ id: it.id, name: it.name, norm: norm(it.name), kind: it.kind || "rig" });
    });
    if (!next.length) return false;
    store.rigs = next;
    return true;
  }

  var RES_KEYS = ["units", "ma", "places", "hotspots", "rigs"];
  var CORE_KEYS = ["units", "ma"];
  var resources = {
    units:    { url: "./data/units.json",           loaded: false, needsRevalidate: false, failed: false, attempted: false, gen: 0, inFlight: null, ingest: ingestUnits },
    ma:       { url: "./data/marine_areas.geojson", loaded: false, needsRevalidate: false, failed: false, attempted: false, gen: 0, inFlight: null, ingest: ingestMa },
    places:   { url: "./data/places.geojson",       loaded: false, needsRevalidate: false, failed: false, attempted: false, gen: 0, inFlight: null, ingest: ingestPlaces },
    hotspots: { url: "./data/hotspots.json",        loaded: false, needsRevalidate: false, failed: false, attempted: false, gen: 0, inFlight: null, ingest: ingestHotspots },
    rigs:     { url: "./data/rigs.json",            loaded: false, needsRevalidate: false, failed: false, attempted: false, gen: 0, inFlight: null, ingest: ingestRigs }
  };

  function syncReadyFlag() {
    for (var i = 0; i < RES_KEYS.length; i++) {
      var res = resources[RES_KEYS[i]];
      if (!res.loaded || res.needsRevalidate) {
        store.ready = false;
        return;
      }
    }
    store.ready = true;
  }

  function maybeDispatchReady() {
    if (loadedVersion > lastDispatchedVersion) {
      lastDispatchedVersion = loadedVersion;
      if (typeof window !== "undefined" && typeof Event === "function" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new Event("salish:tap-ready"));
      }
    }
  }

  function ingestData(unitsDoc, maDoc, placesDoc, hsDoc, rigsDoc) {
    var pairs = [
      ["units", unitsDoc, function () { store.units = {}; }],
      ["ma", maDoc, function () { store.maFeatures = {}; store.maBbox = {}; }],
      ["places", placesDoc, function () { store.places = []; }],
      ["hotspots", hsDoc, function () { store.hotspots = []; }],
      ["rigs", rigsDoc, function () { store.rigs = []; }]
    ];
    for (var i = 0; i < pairs.length; i++) {
      var res = resources[pairs[i][0]];
      res.gen++;
      res.inFlight = null;
      if (res.ingest(pairs[i][1])) {
        res.loaded = true;
        res.needsRevalidate = false;
        res.failed = false;
      } else {
        pairs[i][2]();
        res.loaded = false;
        res.needsRevalidate = false;
      }
    }
    syncReadyFlag();
    loadedVersion++;
    maybeDispatchReady();
    return store;
  }

  function canFetch() {
    return typeof fetch === "function" || (typeof window !== "undefined" && typeof window.fetchOnce === "function");
  }

  function hasCachedHeader(r) {
    if (!r || !r.headers || typeof r.headers.get !== "function") return false;
    var h1 = r.headers.get("x-st-from-cache") || r.headers.get("X-ST-From-Cache");
    var h2 = r.headers.get("x-salish-cached") || r.headers.get("X-Salish-Cached");
    return h1 === "1" || h2 === "1";
  }

  function isStaleOrCached(doc, fromCacheHeader) {
    if (fromCacheHeader) return true;
    if (!doc || typeof doc !== "object") return false;
    return doc.__fromCache === true || doc.stale === true;
  }

  function fetchJ(u, forceLive) {
    if (typeof window !== "undefined" && window.fetchOnce) {
      return (forceLive ? window.fetchOnce(u, { cache: "no-store" }) : window.fetchOnce(u))
        .then(function (d) { return { doc: d, cached: isStaleOrCached(d, false) }; })
        .catch(function () { return { doc: null, cached: false }; });
    }
    var req = forceLive ? fetch(u, { cache: "no-store" }) : fetch(u);
    return req.then(function (r) {
      if (!r || !r.ok) return { doc: null, cached: false };
      var hdrCached = hasCachedHeader(r);
      return r.json().then(function (d) {
        return { doc: d, cached: isStaleOrCached(d, hdrCached) };
      });
    }).catch(function () { return { doc: null, cached: false }; });
  }

  function loadOne(key, forceLive) {
    var res = resources[key];
    if (!res) return Promise.resolve(false);
    if (res.loaded && !res.needsRevalidate) return Promise.resolve(true);
    if (res.loaded && res.needsRevalidate && !forceLive &&
        typeof navigator !== "undefined" && navigator && navigator.onLine === false) {
      return Promise.resolve(true);
    }
    if (res.inFlight) return res.inFlight;
    if (!canFetch()) return Promise.resolve(res.loaded);
    res.attempted = true;
    var reqGen = ++res.gen;
    var bypass = !!(forceLive || res.failed || res.needsRevalidate);
    var req;
    try {
      req = fetchJ(res.url, bypass);
    } catch (e) {
      req = Promise.resolve({ doc: null, cached: false });
    }
    var p = Promise.resolve(req).then(function (out) {
      if (reqGen !== res.gen || (res.loaded && !res.needsRevalidate)) return res.loaded;
      var doc = out ? out.doc : null;
      var cached = !!(out && out.cached);
      var ok = res.ingest(doc);
      if (ok) {
        res.loaded = true;
        res.needsRevalidate = cached;
        res.failed = false;
        loadedVersion++;
      } else {
        res.failed = true;
      }
      if (res.inFlight === p) res.inFlight = null;
      syncReadyFlag();
      return res.loaded && !res.needsRevalidate;
    }, function () {
      if (reqGen !== res.gen) return res.loaded;
      res.failed = true;
      if (res.inFlight === p) res.inFlight = null;
      syncReadyFlag();
      return false;
    });
    res.inFlight = p;
    return p;
  }

  function loadKeys(keys, forceLive) {
    if (!canFetch()) return Promise.resolve(store);
    return Promise.all(keys.map(function (k) { return loadOne(k, forceLive); })).then(function () {
      syncReadyFlag();
      maybeDispatchReady();
      return store;
    });
  }

  function loadCore() {
    return loadKeys(CORE_KEYS, false);
  }

  function load() {
    return loadKeys(RES_KEYS, false);
  }

  function invalidatePending() {
    for (var i = 0; i < RES_KEYS.length; i++) {
      var res = resources[RES_KEYS[i]];
      if ((!res.loaded || res.needsRevalidate) && res.inFlight) {
        res.gen++;
        res.inFlight = null;
      }
    }
  }

  function onOnline() {
    if (onlinePending) return;
    onlinePending = true;
    Promise.resolve().then(function () { onlinePending = false; });
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    invalidatePending();
    var toRetry = [];
    for (var i = 0; i < RES_KEYS.length; i++) {
      var k = RES_KEYS[i];
      var res = resources[k];
      if (res.attempted && (!res.loaded || res.needsRevalidate)) toRetry.push(k);
    }
    if (!toRetry.length) return;
    loadKeys(toRetry, true);
  }

  // ---- Fail-closed geometry resolver ----
  function findStationByName(name) {
    var q = norm(name);
    if (!q || typeof window === "undefined") return null;
    var cur = window.SalishPredictions && window.SalishPredictions.currents;
    if (!cur) return null;
    var ids = Object.keys(cur);
    for (var i = 0; i < ids.length; i++) {
      var st = cur[ids[i]];
      if (!st || st.lat == null || st.lon == null) continue;
      var ns = norm(st.spot || ""), nn = norm(st.station_name || "");
      if (ns === q || nn === q || (q.length >= 6 && (ns.indexOf(q) >= 0 || q.indexOf(ns) >= 0 && ns.length >= 6))) {
        return { id: ids[i], name: st.spot || st.station_name, lon: +st.lon, lat: +st.lat };
      }
    }
    return null;
  }

  function findHotspotByName(name) {
    var q = norm(name);
    var qc = q.replace(/\s+/g, "");
    if (!q || q.length < 4) return null;
    var i, h, hc, base, basec;
    // Exact match first (including hyphen/space-insensitive match e.g. "Mid-Channel Bank" <-> "Midchannel Bank")
    for (i = 0; i < store.hotspots.length; i++) {
      h = store.hotspots[i];
      hc = h.norm.replace(/\s+/g, "");
      base = norm(h.name.replace(/\(.*?\)/g, ""));
      basec = base.replace(/\s+/g, "");
      if (h.norm === q || hc === qc || (base && (base === q || basec === qc))) return h;
    }
    // Contained phrase match (avoid noisy short overlaps)
    for (i = 0; i < store.hotspots.length; i++) {
      h = store.hotspots[i];
      hc = h.norm.replace(/\s+/g, "");
      if ((h.norm.indexOf(q) >= 0 || hc.indexOf(qc) >= 0) && q.length >= 6) return h;
      base = norm(h.name.replace(/\(.*?\)/g, ""));
      basec = base.replace(/\s+/g, "");
      if (base && base.length >= 6 && (q.indexOf(base) >= 0 || qc.indexOf(basec) >= 0)) return h;
    }
    return null;
  }

  function findWaterByName(name) {
    var q = norm(name);
    if (!q || q.length < 4 || typeof window === "undefined") return null;
    var W = window.SalishWaters;
    var list = W && W.waters ? W.waters() : [];
    var i, w, wn, wShort, parts, j;
    for (i = 0; i < list.length; i++) {
      w = list[i];
      if (w.lat == null || w.lon == null) continue; // fail closed: no coordinate -> skip
      wn = norm(w.name);
      wShort = wn.replace(/\s+(river|creek|lake)$/, "").trim();
      if (wn === q || (wShort.length >= 5 && wShort === q)) return w;
      if (w.name.indexOf("/") >= 0) {
        parts = w.name.split("/").map(function (s) { return norm(s).replace(/\s+(river|creek|lake)$/, "").trim(); });
        for (j = 0; j < parts.length; j++) {
          if (parts[j].length >= 4 && parts[j] === q) return w;
        }
      }
    }
    for (i = 0; i < list.length; i++) {
      w = list[i];
      if (w.lat == null || w.lon == null) continue;
      wn = norm(w.name);
      if (q.length >= 6 && wn.indexOf(q) >= 0) return w;
      if (wn.length >= 6 && q.indexOf(wn) >= 0) return w;
    }
    return null;
  }

  function findPlaceByName(name, preferArea) {
    var q = norm(name);
    if (!q || q.length < 4) return null;
    // Reject vague multi-river phrases that aren't a single point
    if (/\brivers\b|\bstreams\b|\breefs\b|\bjetties\b|\bpiers\b|\bspots\b|\bbeaches\b/.test(q)) return null;

    var scored = [];
    for (var i = 0; i < store.places.length; i++) {
      var p = store.places[i];
      var score = 0;
      if (p.norm === q) score = 100;
      else if (p.norm.indexOf(q) >= 0 && (q.length >= 7 || new RegExp("(^| )" + q + "( |$)").test(p.norm))) {
        // Require word-boundary match so "west point" doesn't match "northwest point"
        var wb = new RegExp("(^| )" + q.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&") + "( |$)");
        if (wb.test(p.norm)) score = 70 - Math.min(30, Math.abs(p.norm.length - q.length));
      }
      if (score > 0) {
        if (preferArea && p.marine_area === String(preferArea)) score += 15;
        if (p.kind === "launch" || p.kind === "pier") score += 5;
        scored.push({ p: p, score: score });
      }
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.length ? scored[0].p : null;
  }

  function findUnitById(unitId) {
    var u = store.units[unitId];
    if (!u) return null;
    if (u.kind === "marine_area" || u.kind === "sub_area") {
      var area = u.marine_area || unitId.replace(/^ma:/, "").split("/")[0];
      if (store.maFeatures[area] && store.maBbox[area]) {
        var res = {
          kind: "area",
          area: area,
          unitId: u.id,
          label: u.name,
          feature: store.maFeatures[area],
          bbox: store.maBbox[area]
        };
        if (u.lat != null && u.lon != null) {
          res.point = { lon: +u.lon, lat: +u.lat, name: u.name };
        }
        return res;
      }
    }
    if (u.lat != null && u.lon != null) {
      return { kind: "point", unitId: u.id, label: u.name, lon: +u.lon, lat: +u.lat, source: "units" };
    }
    if (u.kind === "water") {
      var wid = u.id.replace(/^water:/, "").split("#")[0];
      var W = typeof window !== "undefined" && window.SalishWaters;
      var list = W && W.waters ? W.waters() : [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === wid && list[i].lat != null && list[i].lon != null) {
          return { kind: "water", water_id: wid, unitId: u.id, label: list[i].name, lon: +list[i].lon, lat: +list[i].lat };
        }
      }
    }
    return null;
  }

  function resolvePointOnly(text, preferArea) {
    var parts = String(text || "").split(/\s*\/\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      var st = findStationByName(seg);
      if (st) return { kind: "station", station_id: st.id, label: st.name, lon: st.lon, lat: st.lat };
      var hs = findHotspotByName(seg);
      if (hs) return { kind: "hotspot", spot_id: hs.id, label: hs.name, lon: hs.lon, lat: hs.lat, footprint: hs.footprint, bbox: hs.bbox };
      var wt = findWaterByName(seg);
      if (wt) return { kind: "water", water_id: wt.id, unitId: "water:" + wt.id, label: wt.name, lon: +wt.lon, lat: +wt.lat };
      var pl = findPlaceByName(seg, preferArea);
      if (pl) return { kind: "point", label: pl.name, lon: pl.lon, lat: pl.lat, source: "places" };
    }
    return null;
  }

  // Main fail-closed resolver: returns a navigation target with real sourced geometry, or null.
  function resolvePlace(rawLabel, ctx) {
    ctx = ctx || {};
    if (ctx.unitId) {
      var byU = findUnitById(ctx.unitId);
      if (byU) return byU;
    }
    var label = String(rawLabel || "").trim();
    if (!label) return null;

    // 1. Explicit Marine Area tag (including parenthetical like "Marine Area 11 (Browns Point)"
    //    or "South Sound (Marine Area 13)")
    var maMatch = label.match(/Marine Area\s*([\d-]+)/i) || label.match(/\bMA\s*([\d-]+)\b/i);
    if (maMatch) {
      var area = maMatch[1];
      if (store.maFeatures[area] && store.maBbox[area]) {
        var out = {
          kind: "area",
          area: area,
          unitId: "ma:" + area,
          label: label,
          feature: store.maFeatures[area],
          bbox: store.maBbox[area]
        };
        // Check parenthetical or prefix for a specific named point (e.g. "(Browns Point)")
        var paren = label.match(/\(([^)]+)\)/);
        if (paren && !/Marine Area/i.test(paren[1])) {
          var pt = resolvePointOnly(paren[1], area);
          if (pt && pt.lon != null && pt.lat != null) {
            out.point = { lon: pt.lon, lat: pt.lat, name: paren[1].trim() };
          }
        }
        return out;
      }
      return null;
    }

    // 2. Named alias for a Marine Area (e.g. "Hood Canal", "Hood Canal (Hoodsport)", "South Sound")
    var parenM = label.match(/\(([^)]+)\)/);
    var outside = label.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    var outNorm = norm(outside);
    if (MARINE_NAME_ALIASES[outNorm]) {
      var aliasArea = MARINE_NAME_ALIASES[outNorm];
      if (store.maFeatures[aliasArea] && store.maBbox[aliasArea]) {
        var aOut = {
          kind: "area",
          area: aliasArea,
          unitId: "ma:" + aliasArea,
          label: label,
          feature: store.maFeatures[aliasArea],
          bbox: store.maBbox[aliasArea]
        };
        if (parenM) {
          var pInner = resolvePointOnly(parenM[1], aliasArea);
          if (pInner && pInner.lon != null && pInner.lat != null) {
            aOut.point = { lon: pInner.lon, lat: pInner.lat, name: parenM[1].trim() };
          }
        }
        return aOut;
      }
    }

    // 3. Direct point / hotspot / water / station lookup (strip parenthetical first, then full label)
    var preferArea = ctx.marine_area || null;
    var hit = resolvePointOnly(outside, preferArea) || (parenM ? resolvePointOnly(label, preferArea) : null);
    if (hit) {
      hit.label = label;
      return hit;
    }

    // 4. Fallback to context marine_area ONLY when explicitly provided (e.g. Fish guide whereTile with w.marine_area)
    if (preferArea && store.maFeatures[String(preferArea)] && store.maBbox[String(preferArea)]) {
      var fa = String(preferArea);
      return {
        kind: "area",
        area: fa,
        unitId: "ma:" + fa,
        label: label,
        feature: store.maFeatures[fa],
        bbox: store.maBbox[fa]
      };
    }

    // Fail closed: no sourced geometry -> plain text
    return null;
  }

  // ---- Map flash outline (#22D3EE, 3s) & pulse ring ----
  function mapPadding() {
    var w = typeof window !== "undefined" ? window.innerWidth : 1200;
    if (w >= 900) {
      // Reserve space for open side drawers/cards on desktop so target isn't covered
      var leftPad = 404;
      var rightPad = 48;
      if (typeof document !== "undefined") {
        var rc = document.getElementById("runs");
        if (rc && !rc.hidden && rc.classList.contains("open")) rightPad = Math.max(rightPad, 584);
        var card = document.getElementById("card");
        if (card && !card.hidden && card.classList.contains("open")) rightPad = Math.max(rightPad, 420);
      }
      return { top: 84, bottom: 64, left: leftPad, right: rightPad };
    }
    return { top: 76, bottom: 130, left: 32, right: 32 };
  }

  function clearFlash() {
    clearTimeout(flashTimer);
    flashTimer = null;
    var map = typeof window !== "undefined" && window.SalishMap;
    if (map) {
      ["tap-hl-line", "tap-hl-casing", "tap-hl-fill"].forEach(function (id) {
        try { if (map.getLayer(id)) map.removeLayer(id); } catch (e) {}
      });
      try { if (map.getSource("tap-hl")) map.removeSource("tap-hl"); } catch (e) {}
    }
    if (prevMarineState === false && window.SalishOverlays && window.SalishOverlays.setMarine) {
      window.SalishOverlays.setMarine(false);
    }
    prevMarineState = null;
  }

  function flashPolygon(geoFeature, toggleMarineLayer) {
    var map = typeof window !== "undefined" && window.SalishMap;
    if (!map || !geoFeature) return;
    clearFlash();
    if (toggleMarineLayer && window.SalishOverlays && window.SalishOverlays.setMarine) {
      var maBox = typeof document !== "undefined" && document.getElementById("maLayer");
      prevMarineState = !!(maBox && maBox.checked);
      if (!prevMarineState) window.SalishOverlays.setMarine(true);
    }
    try {
      var fc = { type: "FeatureCollection", features: [geoFeature] };
      map.addSource("tap-hl", { type: "geojson", data: fc });
      map.addLayer({
        id: "tap-hl-fill",
        type: "fill",
        source: "tap-hl",
        paint: { "fill-color": CYAN, "fill-opacity": 0.1 }
      });
      map.addLayer({
        id: "tap-hl-casing",
        type: "line",
        source: "tap-hl",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": CASING, "line-opacity": 0.85, "line-width": 5 }
      });
      map.addLayer({
        id: "tap-hl-line",
        type: "line",
        source: "tap-hl",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": CYAN, "line-opacity": 0.95, "line-width": 2.5 }
      });
    } catch (e) { /* style not loaded yet */ }
    flashTimer = setTimeout(clearFlash, FLASH_MS);
  }

  function clearPulse() {
    clearTimeout(pulseTimer);
    pulseTimer = null;
    if (pulseMarker) {
      try { pulseMarker.remove(); } catch (e) {}
      pulseMarker = null;
    }
  }

  function pulsePoint(lon, lat) {
    var map = typeof window !== "undefined" && window.SalishMap;
    if (!map || typeof maplibregl === "undefined" || !maplibregl.Marker) return;
    clearPulse();
    var el = document.createElement("div");
    el.className = "tap-pulse";
    el.setAttribute("aria-hidden", "true");
    pulseMarker = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([lon, lat])
      .addTo(map);
    pulseTimer = setTimeout(clearPulse, FLASH_MS);
  }

  // ---- Back to card chip ----
  function hideBack() {
    if (backBtn) backBtn.hidden = true;
    backRestoreFn = null;
  }

  function showBack(label, restoreFn) {
    if (typeof document === "undefined" || typeof restoreFn !== "function") return;
    if (!backBtn) {
      backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.id = "tapBack";
      backBtn.className = "tap-back";
      backBtn.hidden = true;
      backBtn.addEventListener("click", function () {
        var fn = backRestoreFn;
        hideBack();
        if (fn) fn();
      });
      document.body.appendChild(backBtn);
    }
    backRestoreFn = restoreFn;
    backBtn.textContent = "← Back to " + (label || "card");
    backBtn.setAttribute("aria-label", "Back to " + (label || "card"));
    backBtn.hidden = false;
  }

  function isPhone() {
    return typeof window !== "undefined" && window.innerWidth < 900;
  }

  // ---- Primary map navigation entry ----
  function goPlace(targetOrLabel, opts) {
    opts = opts || {};
    var target = typeof targetOrLabel === "string"
      ? resolvePlace(targetOrLabel, opts)
      : targetOrLabel;
    if (!target) return false;
    var map = typeof window !== "undefined" && window.SalishMap;
    if (!map) return false;

    // On phone, drop open sheets/drawers to peek so the map is clearly visible;
    // on desktop, keep side cards open (only minimize full-screen modals if needed).
    if (opts.onNavigate) opts.onNavigate(isPhone());
    if (isPhone() && window.SalishSheet && window.SalishSheet.close) {
      window.SalishSheet.close();
    }
    if (opts.backFn) {
      showBack(opts.backLabel || "card", opts.backFn);
    }

    var pad = mapPadding();
    if (target.kind === "area" && target.bbox) {
      map.fitBounds(target.bbox, { padding: pad, maxZoom: 12, duration: 750 });
      flashPolygon(target.feature, true);
      if (target.point) pulsePoint(target.point.lon, target.point.lat);
      return true;
    }
    if (target.kind === "hotspot" && target.bbox && target.footprint) {
      map.fitBounds(target.bbox, { padding: pad, maxZoom: 13, duration: 750 });
      flashPolygon({ type: "Feature", properties: {}, geometry: target.footprint }, false);
      pulsePoint(target.lon, target.lat);
      return true;
    }
    if (target.lon != null && target.lat != null) {
      map.flyTo({ center: [target.lon, target.lat], zoom: opts.zoom || 12, padding: pad, duration: 750 });
      pulsePoint(target.lon, target.lat);
      return true;
    }
    return false;
  }

  // ---- Semantic one-tap actions ----
  function goSpecies(speciesId) {
    var id = String(speciesId || "").toLowerCase().trim();
    var S = typeof window !== "undefined" && window.SalishSpecies;
    if (!S || !id) return false;
    if (S.focus) S.focus(id);
    if (S.open) S.open();
    return true;
  }

  function goRig(rigId) {
    var id = String(rigId || "").trim();
    var R = typeof window !== "undefined" && window.SalishRigs;
    if (!R || !R.open || !id) return false;
    R.open({ id: id });
    return true;
  }

  function goStation(stationIdOrName) {
    if (typeof window === "undefined" || !window.SalishOpenCurrent) return false;
    var cur = window.SalishPredictions && window.SalishPredictions.currents;
    if (cur && cur[stationIdOrName]) {
      window.SalishOpenCurrent(stationIdOrName);
      return true;
    }
    var st = findStationByName(stationIdOrName);
    if (st) {
      window.SalishOpenCurrent(st.id);
      return true;
    }
    return false;
  }

  function goMonth(monthNum) {
    var T = typeof window !== "undefined" && window.SalishTime;
    var m = +monthNum;
    if (!T || !(m >= 1 && m <= 12)) return false;
    var r = T.pt(Date.now()), y = m < r.m ? r.y + 1 : r.y;
    T.set(m === r.m ? null : T.fromPT(y, m, 15, 12, 0));
    return true;
  }

  function goDateISO(iso) {
    var T = typeof window !== "undefined" && window.SalishTime;
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!T || !m) return false;
    T.set(T.fromPT(+m[1], +m[2], +m[3], 12, 0));
    return true;
  }

  function goSource(container, num) {
    if (!container) return false;
    var det = container.querySelector("details:has(.sp-src), details.ld-src, details:has(.hs-src-list), details[data-sources]");
    if (!det) {
      var allDet = container.querySelectorAll("details");
      for (var i = 0; i < allDet.length; i++) {
        if (/sources/i.test((allDet[i].querySelector("summary") || {}).textContent || "")) { det = allDet[i]; break; }
      }
    }
    if (det) det.open = true;
    var target = num != null
      ? container.querySelector('li[data-n="' + num + '"], .hs-src-list li:nth-child(' + num + '), .rs-src li:nth-child(' + num + ')')
      : null;
    if (!target) target = det || container.querySelector(".rs-src, .sp-src");
    if (!target) return false;
    target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    target.classList.remove("tap-flash");
    void target.offsetWidth;
    target.classList.add("tap-flash");
    return true;
  }

  function wdfwRuleUrl(areaOrUnit) {
    var s = String(areaOrUnit || "").trim();
    if (!s) return "https://wdfw.wa.gov/fishing/regulations";
    if (store.units[s] && safeHttps(store.units[s].rules_url)) return store.units[s].rules_url;
    var m = s.match(/^(?:ma:)?([\d-]+)/i);
    if (m) {
      var area = m[1];
      if (store.maFeatures[area] && safeHttps(store.maFeatures[area].properties.wdfw_url)) {
        return store.maFeatures[area].properties.wdfw_url;
      }
      if (WDFW_MA_URLS[area]) return WDFW_MA_URLS[area];
    }
    return "https://wdfw.wa.gov/fishing/regulations";
  }

  function directionsUrl(lat, lon) {
    if (typeof lat !== "number" || typeof lon !== "number" || !isFinite(lat) || !isFinite(lon)) return "";
    return "https://www.google.com/maps/dir/?api=1&destination=" + lat.toFixed(6) + "," + lon.toFixed(6);
  }

  // ---- HTML builders ----
  function placeTagHTML(label, opts) {
    opts = opts || {};
    var target = resolvePlace(label, opts);
    if (!target) {
      return '<span class="tap-plain">' + esc(label) + "</span>";
    }
    var attrs = 'data-tap-place="' + esc(label) + '"';
    if (opts.marine_area) attrs += ' data-tap-ma="' + esc(opts.marine_area) + '"';
    if (opts.unitId) attrs += ' data-tap-unit="' + esc(opts.unitId) + '"';
    if (opts.context) attrs += ' data-tap-ctx="' + esc(opts.context) + '"';
    if (opts.runId) attrs += ' data-tap-run="' + esc(opts.runId) + '"';
    if (opts.spId) attrs += ' data-tap-spid="' + esc(opts.spId) + '"';
    return '<button type="button" class="tap-tag" ' + attrs + ' aria-label="Show ' + esc(label) + ' on the map">' +
      PIN_SVG + "<span>" + esc(label) + "</span></button>";
  }

  function speciesChipHTML(speciesId, label, extraText) {
    var id = String(speciesId || "").toLowerCase();
    var text = label || SPECIES_LABELS[id] || id;
    var known = typeof window !== "undefined" && window.SalishSpecies &&
      ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod"].indexOf(id) >= 0;
    if (!known) {
      return '<span class="rs-sp"><i></i>' + esc(text) + (extraText ? esc(extraText) : "") + "</span>";
    }
    return '<button type="button" class="tap-sp" data-tap-species="' + esc(id) + '" aria-label="Open ' + esc(text) + ' Fish guide">' +
      '<i></i><span class="tap-u">' + esc(text) + "</span>" + (extraText ? '<span class="tap-ext">' + esc(extraText) + "</span>" : "") + "</button>";
  }

  // Match known rig/knot names inside a short text string into tappable buttons.
  function matchRigByText(text) {
    var q = norm(text);
    if (!q || !store.rigs.length) return null;
    for (var i = 0; i < store.rigs.length; i++) {
      var r = store.rigs[i];
      if (r.norm.length >= 6 && q.indexOf(r.norm) >= 0) return r;
    }
    return null;
  }

  // ---- Styles (DESIGN.md §25.1 & §25.5: cyan #22D3EE, ≥ 44 px hit area, ≥ 12 px text) ----
  function injectStyles() {
    if (typeof document === "undefined" || document.getElementById("tap-css")) return;
    var st = document.createElement("style");
    st.id = "tap-css";
    st.textContent = [
      ".tap-tag{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:6px 12px;border-radius:999px;border:1px solid rgba(34,211,238,.38);background:var(--st-board-pill,#162030);color:var(--st-chalk-primary,#F1F5F9);font:600 14px/1.2 inherit;cursor:pointer;text-align:left;transition:border-color .15s,background .15s}",
      ".rs-where .tap-tag span,.tap-tag span{padding:0;border:0;border-radius:0;background:none}",
      ".tap-tag:hover,.tap-tag:focus-visible{border-color:#22D3EE;background:rgba(34,211,238,.14);outline:none}",
      ".tap-tag:hover span,.tap-tag:focus-visible span{text-decoration:underline;text-decoration-color:#22D3EE;text-underline-offset:3px}",
      ".tap-tag:focus-visible{outline:2px solid #22D3EE;outline-offset:2px}",
      ".tap-ic{width:14px;height:14px;flex:none;color:#22D3EE}",
      ".tap-plain{display:inline-flex;align-items:center;min-height:32px;padding:4px 10px;border-radius:999px;background:rgba(241,245,249,.06);color:var(--st-chalk-muted,#94A3B8);font-size:14px}",
      ".tap-sp{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 10px 0 0;border:0;background:none;color:var(--st-chalk-primary,#F1F5F9);font:600 14px/1.2 inherit;cursor:pointer}",
      ".tap-sp i{width:9px;height:9px;border-radius:50%;background:var(--c,#22D3EE);flex:none}",
      ".tap-sp .tap-u{text-decoration:underline;text-decoration-color:rgba(34,211,238,.55);text-underline-offset:3px}",
      ".tap-sp:hover .tap-u,.tap-sp:focus-visible .tap-u{color:#22D3EE;text-decoration-color:#22D3EE}",
      ".tap-sp .tap-ext{color:var(--st-chalk-muted,#94A3B8);font-weight:500}",
      ".tap-link{display:inline-flex;align-items:center;gap:5px;min-height:44px;padding:2px 6px;margin:-6px -6px;border:0;border-radius:8px;background:none;color:var(--st-chalk-primary,#F1F5F9);font:inherit;font-weight:600;cursor:pointer;text-decoration:underline;text-decoration-color:rgba(34,211,238,.55);text-underline-offset:3px}",
      ".tap-link:hover,.tap-link:focus-visible{color:#22D3EE;text-decoration-color:#22D3EE}",
      ".tap-dir{display:inline-flex;align-items:center;min-height:44px;padding:0 10px;border-radius:999px;border:1px solid rgba(34,211,238,.35);color:#22D3EE;font:600 12px/1 inherit;text-decoration:none;margin-left:6px}",
      ".tap-dir:hover{background:rgba(34,211,238,.14);text-decoration:underline}",
      ".tap-mon{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-height:44px;min-width:22px;padding:4px 0;border:0;border-radius:8px;background:none;color:inherit;font:inherit;cursor:pointer}",
      ".tap-mon:hover,.tap-mon:focus-visible{background:rgba(34,211,238,.16);outline:none}",
      ".tap-mon:focus-visible{outline:2px solid #22D3EE}",
      ".tap-back{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);z-index:25;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #22D3EE;background:var(--st-board-elevated,#0F1622);color:var(--st-chalk-primary,#F1F5F9);font:600 14px/1 inherit;box-shadow:0 8px 24px rgba(0,0,0,.45);cursor:pointer}",
      ".tap-back:hover,.tap-back:focus-visible{background:rgba(34,211,238,.18);outline:2px solid #22D3EE;outline-offset:2px}",
      "@media (min-width:900px){.tap-back{bottom:24px}}",
      ".tap-pulse{width:28px;height:28px;border-radius:50%;border:3px solid #22D3EE;background:rgba(34,211,238,.22);box-shadow:0 0 0 2px rgba(2,6,23,.85);animation:tapPulse 1.1s ease-out infinite;pointer-events:none}",
      "@keyframes tapPulse{0%{transform:scale(.6);opacity:1}100%{transform:scale(2.4);opacity:0}}",
      ".tap-flash{outline:2px solid #22D3EE;border-radius:8px;background:rgba(34,211,238,.12)!important}",
      ".rs-where{display:flex;flex-wrap:wrap;gap:8px}"
    ].join("\n");
    document.head.appendChild(st);
  }

  // Global delegated handler for standard data-tap-* elements
  function wireDelegation() {
    if (typeof document === "undefined") return;
    document.addEventListener("click", function (e) {
      var el = e.target && e.target.closest && e.target.closest("[data-tap-species],[data-tap-rig],[data-tap-station],[data-tap-month],[data-tap-date],[data-tap-src],[data-tap-place]");
      if (!el) return;
      if (el.hasAttribute("data-tap-species")) {
        e.preventDefault();
        goSpecies(el.getAttribute("data-tap-species"));
        return;
      }
      if (el.hasAttribute("data-tap-rig")) {
        e.preventDefault();
        goRig(el.getAttribute("data-tap-rig"));
        return;
      }
      if (el.hasAttribute("data-tap-station")) {
        e.preventDefault();
        goStation(el.getAttribute("data-tap-station"));
        return;
      }
      if (el.hasAttribute("data-tap-month")) {
        e.preventDefault();
        goMonth(el.getAttribute("data-tap-month"));
        return;
      }
      if (el.hasAttribute("data-tap-date")) {
        e.preventDefault();
        goDateISO(el.getAttribute("data-tap-date"));
        return;
      }
      if (el.hasAttribute("data-tap-src")) {
        e.preventDefault();
        var host = el.closest(".card, .rc-sheet, .sp-pane, .wc, section, article") || document.body;
        goSource(host, el.getAttribute("data-tap-src"));
        return;
      }
      if (el.hasAttribute("data-tap-place") && !el.hasAttribute("data-tap-handled")) {
        e.preventDefault();
        var placeLabel = el.getAttribute("data-tap-place");
        var ma = el.getAttribute("data-tap-ma") || undefined;
        var uid = el.getAttribute("data-tap-unit") || undefined;
        var ctx = el.getAttribute("data-tap-ctx") || "";
        var restore = null;
        var backTitle = "card";
        if (ctx === "run") {
          var rc = document.getElementById("runs");
          var runId = el.getAttribute("data-tap-run") || "";
          backTitle = "run card";
          restore = function () {
            if (window.SalishRuns) {
              if (runId && window.SalishRuns.openRun) window.SalishRuns.openRun(runId);
              else if (window.SalishRuns.open) window.SalishRuns.open();
            }
          };
          goPlace(placeLabel, {
            marine_area: ma,
            unitId: uid,
            backLabel: backTitle,
            backFn: restore,
            onNavigate: function (phone) {
              // On phone, hide the full-screen run calendar so user sees the map; on desktop keep it if side-docked or minimize full-screen dialog
              if (rc && !rc.hidden && phone && window.SalishRuns && window.SalishRuns.close) {
                window.SalishRuns.close();
              } else if (rc && !rc.hidden && !phone) {
                // On desktop #runs is a right-side 420px drawer — keep it open!
              }
            }
          });
          return;
        }
        if (ctx === "species") {
          backTitle = "Fish guide";
          var spId = el.getAttribute("data-tap-spid") || "";
          restore = function () { goSpecies(spId || "chinook"); };
          goPlace(placeLabel, {
            marine_area: ma,
            unitId: uid,
            backLabel: backTitle,
            backFn: restore,
            onNavigate: function () {
              if (window.SalishSpecies && window.SalishSpecies.close) {
                window.SalishSpecies.close();
              }
            }
          });
          return;
        }
        if (ctx === "water") {
          goPlace(placeLabel, {
            marine_area: ma,
            unitId: uid,
            backLabel: "Rivers & Lakes",
            backFn: function () { if (window.SalishWaters && window.SalishWaters.open) window.SalishWaters.open(); },
            onNavigate: function (phone) {
              if (phone && window.SalishWaters && window.SalishWaters.close) window.SalishWaters.close();
            }
          });
          return;
        }
        if (ctx === "reports") {
          goPlace(placeLabel, {
            marine_area: ma,
            unitId: uid,
            backLabel: "catch reports",
            backFn: function () { if (window.SalishReports && window.SalishReports.open) window.SalishReports.open(); },
            onNavigate: function (phone) {
              if (phone && window.SalishReports && window.SalishReports.close) window.SalishReports.close();
            }
          });
          return;
        }
        goPlace(placeLabel, { marine_area: ma, unitId: uid });
      }
    });
  }

  injectStyles();
  wireDelegation();
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("offline", invalidatePending);
    window.addEventListener("online", onOnline);
    window.addEventListener("salish:online", onOnline);
  }
  if (typeof window !== "undefined" && window.SalishFetch && window.SalishFetch.whenDetails) {
    if (window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(loadCore);
    else loadCore();
    window.SalishFetch.whenDetails(load);
  } else {
    load();
  }

  window.SalishTap = {
    CYAN: CYAN,
    ready: load,
    ingestData: ingestData,
    resolvePlace: resolvePlace,
    goPlace: goPlace,
    goSpecies: goSpecies,
    goRig: goRig,
    goStation: goStation,
    goMonth: goMonth,
    goDateISO: goDateISO,
    goSource: goSource,
    wdfwRuleUrl: wdfwRuleUrl,
    directionsUrl: directionsUrl,
    placeTagHTML: placeTagHTML,
    speciesChipHTML: speciesChipHTML,
    matchRigByText: matchRigByText,
    showBack: showBack,
    hideBack: hideBack,
    clearFlash: clearFlash,
    clearPulse: clearPulse,
    _store: store
  };
})();
