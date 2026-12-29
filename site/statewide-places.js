// SalishTides statewide Washington overview anchor & browsing-region catalog (Plan W-Data / Atlas Regions).
// Sourced exclusively from audited in-repo datasets (zero external network or
// geolocation calls). Every place carries explicit source provenance
// (source_agency, source_url, source_file, source_id, verified_date,
// age_cutoff_days, access_type, verbatim access_note, is_marine, browse_region),
// factual summaries (no inferred fishing openings), and fail-closed exclusions
// (no uncertain, closed, seasonal, separate-permit/vehicle-pass, boat-only,
// approximate, parked-entrance-as-ramp, or town-only entries).
// Exports window.SalishStatewide (and module.exports in CommonJS).
(function (root) {
  "use strict";

  var WA_BOUNDS = Object.freeze([
    Object.freeze([-124.85, 45.54]),
    Object.freeze([-116.91, 49.00])
  ]);

  var DAY_MS = 86400000;
  var REGION_DISCLAIMER = "Broad browsing region — not a regulatory or WDFW management boundary.";

  // Exactly 5 broad geographic browsing regions (separate from `basin` and `is_marine`).
  // Union of fit_bounds covers all of WA_BOUNDS including Olympic Peninsula,
  // San Juan Islands, and Southeast WA Blue Mountains.
  var RAW_REGIONS = [
    {
      id: "coast-range",
      name: "Coast Range",
      anchor: [-124.15, 47.25],
      fit_bounds: [[-124.85, 45.54], [-122.95, 49.00]],
      summary: "Washington outer coast, coastal estuaries, and Olympic Peninsula rivers.",
      disclaimer: REGION_DISCLAIMER
    },
    {
      id: "puget-basin",
      name: "Puget Basin",
      anchor: [-122.65, 47.95],
      fit_bounds: [[-123.55, 45.54], [-121.85, 49.00]],
      summary: "Puget Sound, Strait of Juan de Fuca, Hood Canal, and the San Juan Islands.",
      disclaimer: REGION_DISCLAIMER
    },
    {
      id: "cascade-range",
      name: "Cascade Range",
      anchor: [-121.20, 46.75],
      fit_bounds: [[-122.10, 45.54], [-120.20, 49.00]],
      summary: "North, Central, and South Cascade lakes and rivers, plus the Columbia Gorge.",
      disclaimer: REGION_DISCLAIMER
    },
    {
      id: "columbia-plateau",
      name: "Columbia Plateau",
      anchor: [-118.95, 46.55],
      fit_bounds: [[-120.55, 45.54], [-116.91, 47.65]],
      summary: "Columbia Basin reservoirs, lower Columbia and Snake corridors, and Southeast WA.",
      disclaimer: REGION_DISCLAIMER
    },
    {
      id: "okanogan-highlands",
      name: "Okanogan Highlands",
      anchor: [-118.55, 48.45],
      fit_bounds: [[-120.30, 47.45], [-116.91, 49.00]],
      summary: "Northern and Northeast Washington highland lakes from the Okanogan to Spokane County.",
      disclaimer: REGION_DISCLAIMER
    }
  ];

  var REGIONS = Object.freeze(RAW_REGIONS.map(function (r) {
    return Object.freeze(Object.assign({}, r, {
      anchor: Object.freeze([r.anchor[0], r.anchor[1]]),
      fit_bounds: Object.freeze([
        Object.freeze([r.fit_bounds[0][0], r.fit_bounds[0][1]]),
        Object.freeze([r.fit_bounds[1][0], r.fit_bounds[1][1]])
      ])
    }));
  }));

  var REGION_BY_ID = Object.create(null);
  for (var ri = 0; ri < REGIONS.length; ri++) {
    REGION_BY_ID[REGIONS[ri].id] = REGIONS[ri];
  }

  var RAW_PLACES = [
    {
      id: "wa-west-puget-edmonds-pier",
      name: "Edmonds Pier",
      region: "west",
      basin: "puget",
      browse_region: "puget-basin",
      is_marine: true,
      lat: 47.811149,
      lon: -122.388825,
      source_file: "site/data/places.geojson",
      source_id: "Edmonds Pier",
      source_agency: "WDFW",
      source_url: "https://wdfw.wa.gov/places-to-go/fishing-piers/edmonds-pier",
      access_type: "pier",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Public fishing pier with parking, restrooms, and ADA access (WDFW).",
      summary: "WDFW-listed public fishing pier in Marine Area 9 with parking, restrooms, and ADA access. Check WDFW regulations before fishing.",
      open_action: { type: "place", id: "pier:Edmonds Pier", area_id: "9" },
      priority: 1
    },
    {
      id: "wa-central-gorge-drano-launch",
      name: "Drano Lake Launch",
      region: "central",
      basin: "central",
      browse_region: "cascade-range",
      is_marine: false,
      lat: 45.71043,
      lon: -121.63939,
      source_file: "data/lake_recon/drano-lake.json",
      source_id: "Drano Lake boat launch",
      source_agency: "WDFW / Skamania County",
      source_url: "https://wdfw.wa.gov/fishing/locations/lowland-lakes/drano-lake",
      access_type: "boat-launch",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Skamania County site; concrete ramp; restrooms; year-round. See WDFW Drano parking/access alert.",
      summary: "Skamania County site; concrete ramp; restrooms; year-round. See WDFW Drano parking/access alert. Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "drano-lake:Drano Lake boat launch" },
      priority: 2
    },
    {
      id: "wa-east-moses-cascade-shore",
      name: "Moses Lake Shore",
      region: "east",
      basin: "east",
      browse_region: "columbia-plateau",
      is_marine: false,
      lat: 47.13897,
      lon: -119.31491,
      source_file: "data/lake_recon/moses-lake.json",
      source_id: "WDFW shore site near Cascade (100+ m)",
      source_agency: "WDFW",
      source_url: "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
      access_type: "shore",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "100+ m shore.",
      summary: "WDFW-mapped 100+ m public shore fishing site near Cascade on Moses Lake. Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "moses-lake:WDFW shore site near Cascade (100+ m)" },
      priority: 3
    },
    {
      id: "wa-west-coast-chehalis",
      name: "Chehalis River",
      region: "west",
      basin: "coast",
      browse_region: "coast-range",
      is_marine: false,
      lat: 46.95815,
      lon: -123.83461,
      source_file: "site/data/waters.json",
      source_id: "chehalis-river",
      source_agency: "USGS GNIS / WDFW",
      source_url: "https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names/1503931",
      access_type: "geographic-reference",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Geographic reference only (USGS GNIS stream mouth, feature 1503931, Grays Harbor County) — no public shore or launch access promised; verify access locally and check WDFW regulations.",
      summary: "Grays Harbor river mouth geographic reference (USGS GNIS feature 1503931). No public access promised — verify shore/launch access locally and check WDFW regulations.",
      open_action: { type: "water", id: "chehalis-river", area_id: "2-2" },
      priority: 4
    },
    {
      id: "wa-east-spokane-newman-pier",
      name: "Newman Lake Pier",
      region: "east",
      basin: "east",
      browse_region: "okanogan-highlands",
      is_marine: false,
      lat: 47.77283,
      lon: -117.08509,
      source_file: "data/lake_recon/newman-lake.json",
      source_id: "WDFW shore site: fishing pier",
      source_agency: "WDFW",
      source_url: "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
      access_type: "pier",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Fishing pier and limited shore.",
      summary: "WDFW-mapped fishing pier and limited shore access on Newman Lake (Spokane County). Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "newman-lake:WDFW shore site: fishing pier" },
      priority: 5
    },
    {
      id: "wa-east-osoyoos-ada-shore",
      name: "Osoyoos Lake Shore",
      region: "east",
      basin: "east",
      browse_region: "okanogan-highlands",
      is_marine: false,
      lat: 48.94939,
      lon: -119.430549,
      source_file: "data/lake_recon/osoyoos-lake.json",
      source_id: "WDFW shore site 10346 (south end, ADA)",
      source_agency: "WDFW",
      source_url: "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
      access_type: "shore",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "500+ m of shore fishing, ADA access available (WDFW).",
      summary: "WDFW-mapped 500+ m shore fishing area with ADA access on the WA south end of Osoyoos Lake. Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "osoyoos-lake:WDFW shore site 10346 (south end, ADA)" },
      priority: 6
    },
    {
      id: "wa-west-strait-dungeness",
      name: "Dungeness River",
      region: "west",
      basin: "strait",
      browse_region: "puget-basin",
      is_marine: false,
      lat: 48.15093,
      lon: -123.13546,
      source_file: "site/data/waters.json",
      source_id: "dungeness-river",
      source_agency: "USGS GNIS / WDFW",
      source_url: "https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names/1528593",
      access_type: "geographic-reference",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Geographic reference only (USGS GNIS stream mouth, feature 1528593, Clallam County) — no public shore or launch access promised; verify access locally and check WDFW regulations.",
      summary: "Strait of Juan de Fuca river mouth geographic reference (USGS GNIS feature 1528593). No public access promised — verify shore/launch access locally and check WDFW regulations.",
      open_action: { type: "water", id: "dungeness-river", area_id: "6" },
      priority: 7
    },
    {
      id: "wa-central-wenatchee-glacier-view",
      name: "Lake Wenatchee",
      region: "central",
      basin: "central",
      browse_region: "cascade-range",
      is_marine: false,
      lat: 47.823292,
      lon: -120.810024,
      source_file: "data/lake_recon/lake-wenatchee.json",
      source_id: "Glacier View Campground (south shore)",
      source_agency: "USFS",
      source_url: "https://www.fs.usda.gov/recarea/okawen/recarea/?recid=58777",
      access_type: "shore",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "South shore; 16 walk-in lakeshore sites. WDFW (2008) cites a small primitive USFS launch; angler article names Glacier View.",
      summary: "USFS south shore; 16 walk-in lakeshore sites on Lake Wenatchee (Central Cascades). Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "lake-wenatchee:Glacier View Campground (south shore)" },
      priority: 8
    },
    {
      id: "wa-east-wallula-shore",
      name: "Lake Wallula Shore",
      region: "east",
      basin: "east",
      browse_region: "columbia-plateau",
      is_marine: false,
      lat: 46.02583,
      lon: -118.93925,
      source_file: "data/lake_recon/lake-wallula.json",
      source_id: "WDFW shore site 10399",
      source_agency: "WDFW",
      source_url: "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
      access_type: "shore",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Shore fishing (WDFW).",
      summary: "WDFW-mapped public shore fishing site on Lake Wallula (McNary Pool, Columbia River). Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "lake-wallula:WDFW shore site 10399" },
      priority: 9
    },
    {
      id: "wa-west-coast-hoh",
      name: "Hoh River",
      region: "west",
      basin: "coast",
      browse_region: "coast-range",
      is_marine: false,
      lat: 47.74952,
      lon: -124.43909,
      source_file: "site/data/waters.json",
      source_id: "hoh-river",
      source_agency: "USGS GNIS / WDFW",
      source_url: "https://edits.nationalmap.gov/apps/gaz-domestic/public/search/names/1531464",
      access_type: "geographic-reference",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Geographic reference only (USGS GNIS stream mouth, feature 1531464, Jefferson County) — no public shore or launch access promised; verify access locally and check WDFW regulations.",
      summary: "North Coast river mouth geographic reference (USGS GNIS feature 1531464, Jefferson County). No public access promised — verify shore/launch access locally and check WDFW regulations.",
      open_action: { type: "water", id: "hoh-river", area_id: "3" },
      priority: 10
    },
    {
      id: "wa-east-curlew-platform",
      name: "Curlew Lake Platform",
      region: "east",
      basin: "east",
      browse_region: "okanogan-highlands",
      is_marine: false,
      lat: 48.76232,
      lon: -118.66402,
      source_file: "data/lake_recon/curlew-lake.json",
      source_id: "WDFW shore site: fishing platform",
      source_agency: "WDFW",
      source_url: "https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/ShoreFishingSites/MapServer/0",
      access_type: "pier",
      verified_date: "2026-12-23",
      age_cutoff_days: 365,
      access_note: "Fishing platform.",
      summary: "WDFW-mapped public fishing platform on Curlew Lake (Ferry County). Check WDFW regulations before fishing.",
      open_action: { type: "recon_spot", id: "curlew-lake:WDFW shore site: fishing platform" },
      priority: 11
    }
  ];

  var PLACES = Object.freeze(RAW_PLACES.map(function (p) {
    return Object.freeze(Object.assign({}, p, {
      open_action: Object.freeze(Object.assign({}, p.open_action))
    }));
  }));

  var BY_ID = Object.create(null);
  for (var idx = 0; idx < PLACES.length; idx++) {
    BY_ID[PLACES[idx].id] = PLACES[idx];
  }

  // Validated Washington water/fishing basin corridors (never matches dry upland
  // blind geometric centre of WA_BOUNDS [47.27, -120.88] or out-of-state points).
  var BASIN_CORRIDORS = Object.freeze([
    // West — Coast (Ilwaco, Willapa, Grays Harbor, La Push, Hoh, Neah Bay)
    Object.freeze({ basin: "coast", region: "west", minLat: 46.20, maxLat: 48.45, minLon: -124.80, maxLon: -123.75 }),
    // West — Strait of Juan de Fuca & San Juan Islands (MA 5, 6, 7)
    Object.freeze({ basin: "strait", region: "west", minLat: 48.05, maxLat: 48.42, minLon: -124.40, maxLon: -122.75 }),
    Object.freeze({ basin: "strait", region: "west", minLat: 48.38, maxLat: 49.00, minLon: -123.33, maxLon: -122.35 }),
    // West — Puget Sound, Hood Canal, metro lakes, Lower Columbia tidal
    Object.freeze({ basin: "puget", region: "west", minLat: 46.98, maxLat: 48.38, minLon: -122.85, maxLon: -121.95 }),
    Object.freeze({ basin: "puget", region: "west", minLat: 47.28, maxLat: 47.92, minLon: -123.35, maxLon: -122.60 }),
    Object.freeze({ basin: "puget", region: "west", minLat: 45.55, maxLat: 46.25, minLon: -123.40, maxLon: -122.40 }),
    // Central — Columbia Gorge (Drano / Wind / Klickitat), Wenatchee / Chelan, Rimrock, Wanapum
    Object.freeze({ basin: "central", region: "central", minLat: 45.58, maxLat: 45.85, minLon: -122.05, maxLon: -121.05 }),
    Object.freeze({ basin: "central", region: "central", minLat: 47.72, maxLat: 48.38, minLon: -120.95, maxLon: -120.00 }),
    Object.freeze({ basin: "central", region: "central", minLat: 46.55, maxLat: 46.75, minLon: -121.30, maxLon: -120.95 }),
    Object.freeze({ basin: "central", region: "central", minLat: 46.85, maxLat: 47.25, minLon: -120.15, maxLon: -119.85 }),
    // East — Osoyoos / Brewster, Banks / Moses / Potholes / Seep, Hanford / Wallula, Curlew / NE lakes, Spokane / Newman / Sprague, Snake River
    Object.freeze({ basin: "east", region: "east", minLat: 47.95, maxLat: 49.00, minLon: -120.05, maxLon: -119.15 }),
    Object.freeze({ basin: "east", region: "east", minLat: 46.82, maxLat: 47.95, minLon: -119.98, maxLon: -118.95 }),
    Object.freeze({ basin: "east", region: "east", minLat: 45.88, maxLat: 46.82, minLon: -119.98, maxLon: -118.80 }),
    Object.freeze({ basin: "east", region: "east", minLat: 47.85, maxLat: 48.95, minLon: -118.85, maxLon: -117.30 }),
    Object.freeze({ basin: "east", region: "east", minLat: 47.15, maxLat: 47.90, minLon: -118.25, maxLon: -116.95 }),
    Object.freeze({ basin: "east", region: "east", minLat: 46.20, maxLat: 46.75, minLon: -118.90, maxLon: -116.95 })
  ]);

  function parseIsoDateUtc(iso) {
    if (typeof iso !== "string") return NaN;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
    var dt = new Date(Date.UTC(y, mo - 1, d, 0, 0, 0));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return NaN;
    return dt.getTime();
  }

  function isPlaceFresh(p, nowMs, globalMaxAge) {
    var verifiedMs = parseIsoDateUtc(p.verified_date);
    if (!isFinite(verifiedMs) || verifiedMs > nowMs) return false;
    var cutoffDays = typeof p.age_cutoff_days === "number" ? p.age_cutoff_days : 365;
    if (globalMaxAge !== null) cutoffDays = Math.min(cutoffDays, globalMaxAge);
    if (!isFinite(cutoffDays) || cutoffDays < 0) return false;
    var ageDays = (nowMs - verifiedMs) / DAY_MS;
    return ageDays <= cutoffDays;
  }

  function isWithinWaBounds(lat, lon) {
    return typeof lat === "number" && typeof lon === "number" &&
      isFinite(lat) && isFinite(lon) &&
      lat >= WA_BOUNDS[0][1] && lat <= WA_BOUNDS[1][1] &&
      lon >= WA_BOUNDS[0][0] && lon <= WA_BOUNDS[1][0];
  }

  function validateBasinForPoint(lat, lon) {
    var la = typeof lat === "number" ? lat : NaN;
    var lo = typeof lon === "number" ? lon : NaN;
    if (!isWithinWaBounds(la, lo)) return null;
    for (var i = 0; i < BASIN_CORRIDORS.length; i++) {
      var c = BASIN_CORRIDORS[i];
      if (la >= c.minLat && la <= c.maxLat && lo >= c.minLon && lo <= c.maxLon) {
        return { basin: c.basin, region: c.region, valid: true };
      }
    }
    return null;
  }

  function degDist(a, b) {
    var dLat = a.lat - b.lat;
    var dLon = a.lon - b.lon;
    return Math.sqrt(dLat * dLat + dLon * dLon);
  }

  function parseViewportBounds(vb) {
    if (!vb || typeof vb !== "object") return null;
    var w, s, e, n;
    if (Array.isArray(vb) && vb.length === 2 && Array.isArray(vb[0]) && Array.isArray(vb[1])) {
      w = Number(vb[0][0]); s = Number(vb[0][1]);
      e = Number(vb[1][0]); n = Number(vb[1][1]);
    } else if (typeof vb.getWest === "function" && typeof vb.getSouth === "function" &&
               typeof vb.getEast === "function" && typeof vb.getNorth === "function") {
      w = Number(vb.getWest()); s = Number(vb.getSouth());
      e = Number(vb.getEast()); n = Number(vb.getNorth());
    } else {
      w = Number(vb.west); s = Number(vb.south);
      e = Number(vb.east); n = Number(vb.north);
    }
    if (!isFinite(w) || !isFinite(s) || !isFinite(e) || !isFinite(n) || w > e || s > n) return null;
    return { west: w, south: s, east: e, north: n };
  }

  function selectPlaces(opts) {
    opts = opts || {};
    var nowMs = opts.nowMs != null ? Number(opts.nowMs) : Date.now();
    if (!isFinite(nowMs)) return [];
    var globalMaxAge = opts.maxAgeDays != null ? Number(opts.maxAgeDays) : null;
    if (globalMaxAge !== null && (!isFinite(globalMaxAge) || globalMaxAge < 0)) return [];
    var vb = parseViewportBounds(opts.viewportBounds);

    var eligible = [];
    for (var i = 0; i < PLACES.length; i++) {
      var p = PLACES[i];
      if (!isPlaceFresh(p, nowMs, globalMaxAge)) continue;
      // Viewport-first filtering BEFORE narrow-phone cap
      if (vb && (p.lon < vb.west || p.lon > vb.east || p.lat < vb.south || p.lat > vb.north)) continue;
      eligible.push(p);
    }

    eligible.sort(function (a, b) {
      return (a.priority - b.priority) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });

    var vw = opts.viewportWidth != null ? Number(opts.viewportWidth) : 1440;
    var narrow = isFinite(vw) && vw <= 420;
    var cap = narrow ? 6 : eligible.length;
    var sep = opts.minSepDeg != null && isFinite(Number(opts.minSepDeg))
      ? Math.max(0, Number(opts.minSepDeg))
      : (narrow ? 0.95 : 0.45);

    var chosen = [];
    function tooClose(cand) {
      for (var j = 0; j < chosen.length; j++) {
        if (degDist(cand, chosen[j]) < sep) return true;
      }
      return false;
    }

    // Pass 1: deterministic regional balance (at least 1 West, 1 Central, 1 East when eligible & separated)
    var regions = ["west", "central", "east"];
    for (var r = 0; r < regions.length && chosen.length < cap; r++) {
      for (var k = 0; k < eligible.length; k++) {
        if (eligible[k].region === regions[r] && !tooClose(eligible[k])) {
          chosen.push(eligible[k]);
          break;
        }
      }
    }

    // Pass 2: fill remaining slots in strict priority order respecting minSepDeg
    for (var m = 0; m < eligible.length && chosen.length < cap; m++) {
      var cand = eligible[m];
      if (chosen.indexOf(cand) >= 0) continue;
      if (!tooClose(cand)) chosen.push(cand);
    }

    chosen.sort(function (a, b) {
      return (a.priority - b.priority) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return chosen;
  }

  function getPlaceById(id) {
    if (typeof id !== "string" || !id) return null;
    return BY_ID[id] || null;
  }

  function getRegionById(id) {
    if (typeof id !== "string" || !id) return null;
    return REGION_BY_ID[id] || null;
  }

  function getPlacesByRegion(regionId, opts) {
    if (typeof regionId !== "string" || !REGION_BY_ID[regionId]) return [];
    opts = opts || {};
    var nowMs = opts.nowMs != null ? Number(opts.nowMs) : Date.now();
    if (!isFinite(nowMs)) return [];
    var globalMaxAge = opts.maxAgeDays != null ? Number(opts.maxAgeDays) : null;
    if (globalMaxAge !== null && (!isFinite(globalMaxAge) || globalMaxAge < 0)) return [];

    var out = [];
    for (var i = 0; i < PLACES.length; i++) {
      var p = PLACES[i];
      if (p.browse_region !== regionId) continue;
      if (!isPlaceFresh(p, nowMs, globalMaxAge)) continue;
      out.push(p);
    }
    out.sort(function (a, b) {
      return (a.priority - b.priority) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return out;
  }

  var api = Object.freeze({
    WA_BOUNDS: WA_BOUNDS,
    REGIONS: REGIONS,
    PLACES: PLACES,
    selectPlaces: selectPlaces,
    validateBasinForPoint: validateBasinForPoint,
    getPlaceById: getPlaceById,
    getRegionById: getRegionById,
    getPlacesByRegion: getPlacesByRegion
  });

  if (typeof root !== "undefined" && root) {
    root.SalishStatewide = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
