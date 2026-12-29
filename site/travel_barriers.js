// Offline WA travel barriers, chokepoints & drive-screen adapter.
// Pure offline calculation: no location API, network, storage, or tracking.
// Compatible with site/drive-screen.js (window.SalishDrive), site/towns.js
// (window.SalishTowns), and site/finder.js (SalishFinderRules.screen).
(function (root) {
  "use strict";

  var WSF_FERRY_FLOOR_MIN = 45;
  var WINTER_PASS_MONTHS = [11, 12, 1, 2, 3];

  var WINTER_PASS_FLOORS = {
    i90: {
      id: "i90-snoqualmie",
      corridor: "I-90 Snoqualmie Pass",
      pattern: /Snoqualmie/i,
      addMinutes: 30,
      minMinutes: 90,
      label: "I-90 Snoqualmie Pass (winter floor)"
    },
    us2: {
      id: "us2-stevens",
      corridor: "US-2 Stevens Pass",
      pattern: /Stevens Pass/i,
      addMinutes: 35,
      minMinutes: 120,
      label: "US-2 Stevens Pass (winter floor)"
    }
  };

  var CHOKEPOINTS = {
    tacomaNarrows: /Tacoma Narrows/i,
    hoodCanalBridge: /Hood Canal Bridge/i,
    deceptionPass: /Deception Pass/i,
    agatePass: /Agate Pass/i,
    wsfFerry: /WSF\b|Ferry/i
  };

  // Ferry-only islands & exclaves that must fail closed (null) without ferry mode.
  var FERRY_ONLY_ZONES = [
    { id: "vashon", ferryGroup: "vashon", label: "Vashon / Maury Island", s: 47.33, n: 47.515, w: -122.52, e: -122.38 },
    { id: "san-juan-island", ferryGroup: "san-juans", label: "San Juan Island", s: 48.44, n: 48.62, w: -123.18, e: -122.96 },
    { id: "orcas", ferryGroup: "san-juans", label: "Orcas Island", s: 48.58, n: 48.74, w: -123.06, e: -122.77 },
    { id: "lopez", ferryGroup: "san-juans", label: "Lopez Island", s: 48.42, n: 48.58, w: -122.96, e: -122.80 },
    { id: "anderson", ferryGroup: null, label: "Anderson Island", s: 47.12, n: 47.205, w: -122.74, e: -122.655 },
    { id: "blake", ferryGroup: null, label: "Blake Island", s: 47.528, n: 47.552, w: -122.505, e: -122.475 },
    { id: "hat", ferryGroup: null, label: "Hat Island", s: 48.005, n: 48.028, w: -122.338, e: -122.305 },
    { id: "point-roberts", ferryGroup: null, label: "Point Roberts", s: 48.96, n: 49.005, w: -123.10, e: -123.00 }
  ];

  // Tight shore-zone boxes used only to verify no water teleport occurred.
  // Split Whidbey & Kitsap boxes prevent swallowing Tacoma/Point Defiance or Port Townsend/Hadlock.
  var SHORE_ZONES = {
    whidbey: [
      { s: 48.21, n: 48.385, w: -122.765, e: -122.58 },
      { s: 47.895, n: 48.22, w: -122.73, e: -122.34 }
    ],
    olympicNorth: [
      { s: 47.95, n: 48.209, w: -124.75, e: -122.735 },
      { s: 48.209, n: 48.39, w: -124.75, e: -123.00 }
    ],
    kitsap: [
      { s: 47.285, n: 47.71, w: -122.76, e: -122.545 },
      { s: 47.58, n: 47.87, w: -122.76, e: -122.465 }
    ],
    eastSound: [
      { s: 47.09, n: 48.16, w: -122.536, e: -121.95 }
    ]
  };

  // Washington State Ferries corridors with conservative wait + crossing floors (>= 45m).
  var WSF_ROUTES = [
    {
      id: "seattle-bainbridge",
      label: "WSF Seattle-Bainbridge Ferry (45m+ floor)",
      floorMinutes: 50,
      a: { lat: 47.606, lon: -122.333 },
      b: { lat: 47.63, lon: -122.518 }
    },
    {
      id: "seattle-bremerton",
      label: "WSF Seattle-Bremerton Ferry (45m+ floor)",
      floorMinutes: 75,
      a: { lat: 47.606, lon: -122.333 },
      b: { lat: 47.57, lon: -122.64 }
    },
    {
      id: "edmonds-kingston",
      label: "WSF Edmonds-Kingston Ferry (45m+ floor)",
      floorMinutes: 50,
      a: { lat: 47.811, lon: -122.37 },
      b: { lat: 47.8, lon: -122.5 }
    },
    {
      id: "mukilteo-clinton",
      label: "WSF Mukilteo-Clinton Ferry (45m+ floor)",
      floorMinutes: 45,
      a: { lat: 47.943, lon: -122.3 },
      b: { lat: 47.98, lon: -122.355 }
    },
    {
      id: "port-townsend-coupeville",
      label: "WSF Port Townsend-Coupeville Ferry (45m+ floor)",
      floorMinutes: 60,
      a: { lat: 48.114, lon: -122.76 },
      b: { lat: 48.218, lon: -122.685 }
    },
    {
      id: "fauntleroy-vashon",
      label: "WSF Fauntleroy-Vashon Ferry (45m+ floor)",
      floorMinutes: 45,
      a: { lat: 47.523, lon: -122.393 },
      b: { lat: 47.4112, lon: -122.4551, islandZone: "vashon" }
    },
    {
      id: "point-defiance-tahlequah",
      label: "WSF Pt. Defiance-Tahlequah Ferry (45m+ floor)",
      floorMinutes: 45,
      a: { lat: 47.305, lon: -122.514 },
      b: { lat: 47.4112, lon: -122.4551, islandZone: "vashon" }
    },
    {
      id: "anacortes-san-juans",
      label: "WSF Anacortes-San Juans Ferry (45m+ floor)",
      floorMinutes: 95,
      a: { lat: 48.51, lon: -122.61 },
      b: { lat: 48.5339, lon: -123.019, islandZone: "san-juans" }
    }
  ];

  function roundUp5(minutes) {
    return Math.max(5, Math.ceil(minutes / 5) * 5);
  }

  function inBox(p, b) {
    return p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e;
  }

  function inAnyBox(p, boxes) {
    for (var i = 0; i < boxes.length; i++) {
      if (inBox(p, boxes[i])) return true;
    }
    return false;
  }

  function isValidPoint(p) {
    return !!p && typeof p === "object" && Number.isFinite(p.lat) && Number.isFinite(p.lon);
  }

  function ferryOnlyRecord(p) {
    if (!isValidPoint(p)) return null;
    for (var i = 0; i < FERRY_ONLY_ZONES.length; i++) {
      if (inBox(p, FERRY_ONLY_ZONES[i])) return FERRY_ONLY_ZONES[i];
    }
    return null;
  }

  function ferryOnlyZone(p) {
    var rec = ferryOnlyRecord(p);
    return rec ? rec.id : null;
  }

  function shoreZone(p) {
    if (!isValidPoint(p)) return null;
    if (ferryOnlyZone(p)) return "island:" + ferryOnlyZone(p);
    if (inAnyBox(p, SHORE_ZONES.whidbey)) return "whidbey";
    if (inAnyBox(p, SHORE_ZONES.olympicNorth)) return "olympicNorth";
    if (inAnyBox(p, SHORE_ZONES.kitsap)) return "kitsap";
    if (inAnyBox(p, SHORE_ZONES.eastSound)) return "eastSound";
    return "mainland";
  }

  function isWinterDate(dateInput) {
    if (!dateInput) return false;
    var month = 0;
    if (typeof dateInput === "string") {
      var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateInput.trim());
      if (m) month = Number(m[2]);
    } else if (dateInput instanceof Date && Number.isFinite(dateInput.getTime())) {
      month = dateInput.getUTCMonth() + 1;
    } else if (typeof dateInput === "number" && Number.isFinite(dateInput)) {
      month = new Date(dateInput).getUTCMonth() + 1;
    }
    return WINTER_PASS_MONTHS.indexOf(month) !== -1;
  }

  function applyFerryFloor(minutes) {
    if (!Number.isFinite(minutes) || minutes < 0) return null;
    return Math.max(WSF_FERRY_FLOOR_MIN, roundUp5(minutes));
  }

  function applyWinterPassFloor(route, winterEnabled) {
    if (!route || !Number.isFinite(route.minutes)) return null;
    if (!winterEnabled) {
      return {
        minutes: route.minutes,
        via: route.via,
        winterApplied: false,
        winterCorridors: []
      };
    }
    var viaText = String(route.via || "");
    var minutes = route.minutes;
    var tags = [];
    var corridors = [];

    if (WINTER_PASS_FLOORS.i90.pattern.test(viaText)) {
      minutes = Math.max(
        WINTER_PASS_FLOORS.i90.minMinutes,
        minutes + WINTER_PASS_FLOORS.i90.addMinutes
      );
      tags.push(WINTER_PASS_FLOORS.i90.label);
      corridors.push(WINTER_PASS_FLOORS.i90.id);
    }
    if (WINTER_PASS_FLOORS.us2.pattern.test(viaText)) {
      minutes = Math.max(
        WINTER_PASS_FLOORS.us2.minMinutes,
        minutes + WINTER_PASS_FLOORS.us2.addMinutes
      );
      tags.push(WINTER_PASS_FLOORS.us2.label);
      corridors.push(WINTER_PASS_FLOORS.us2.id);
    }

    if (!tags.length) {
      return {
        minutes: route.minutes,
        via: route.via,
        winterApplied: false,
        winterCorridors: []
      };
    }
    var mergedVia = mergeVia(viaText, tags);
    return {
      minutes: roundUp5(minutes),
      via: mergedVia,
      winterApplied: true,
      winterCorridors: corridors
    };
  }

  function mergeVia(baseVia, extraList) {
    var parts = [];
    if (baseVia) {
      String(baseVia).split(" · ").forEach(function (part) {
        var clean = part.trim();
        if (clean && parts.indexOf(clean) === -1) parts.push(clean);
      });
    }
    (extraList || []).forEach(function (item) {
      if (!item) return;
      String(item).split(" · ").forEach(function (part) {
        var clean = part.trim();
        if (clean && parts.indexOf(clean) === -1) parts.push(clean);
      });
    });
    return parts.join(" · ");
  }

  function listBarriers(viaText) {
    var text = String(viaText || "");
    var out = [];
    if (CHOKEPOINTS.tacomaNarrows.test(text)) out.push("tacoma-narrows");
    if (CHOKEPOINTS.hoodCanalBridge.test(text)) out.push("hood-canal-bridge");
    if (CHOKEPOINTS.deceptionPass.test(text)) out.push("deception-pass");
    if (CHOKEPOINTS.agatePass.test(text)) out.push("agate-pass");
    if (CHOKEPOINTS.wsfFerry.test(text)) out.push("wsf-ferry");
    if (WINTER_PASS_FLOORS.i90.pattern.test(text)) out.push("i90-snoqualmie");
    if (WINTER_PASS_FLOORS.us2.pattern.test(text)) out.push("us2-stevens");
    return out;
  }

  // Fail-closed guard: reject any road-only route that would imply water teleport.
  function verifyRoadBarriers(from, to, route) {
    if (!route || !Number.isFinite(route.minutes)) return false;
    var zA = shoreZone(from), zB = shoreZone(to);
    if (!zA || !zB) return false;
    var via = String(route.via || "");

    // Ferry-only islands/exclaves cannot be reached by road from off-island.
    if ((zA.indexOf("island:") === 0 || zB.indexOf("island:") === 0) && zA !== zB) {
      return false;
    }

    var pair = [zA, zB].sort().join("|");
    // Mainland East Sound <-> Kitsap/Bainbridge must cross Tacoma Narrows or US 101 south.
    if (pair === "eastSound|kitsap") {
      if (!CHOKEPOINTS.tacomaNarrows.test(via) && !/US 101/i.test(via)) return false;
    }
    // Kitsap/Bainbridge <-> Whidbey Island must cross both Tacoma Narrows/US 101 and Deception Pass.
    if (pair === "kitsap|whidbey") {
      if (!CHOKEPOINTS.deceptionPass.test(via)) return false;
      if (!CHOKEPOINTS.tacomaNarrows.test(via) && !/US 101/i.test(via)) return false;
    }
    // North Olympic Peninsula <-> Whidbey Island must cross Hood Canal Bridge/US 101 and Deception Pass.
    if (pair === "olympicNorth|whidbey") {
      if (!CHOKEPOINTS.deceptionPass.test(via)) return false;
      if (!CHOKEPOINTS.hoodCanalBridge.test(via) && !/US 101/i.test(via)) return false;
    }
    // Whidbey Island <-> any non-Whidbey shore must cross Deception Pass.
    if ((zA === "whidbey" || zB === "whidbey") && zA !== zB) {
      if (!CHOKEPOINTS.deceptionPass.test(via)) return false;
    }
    // Kitsap <-> North Olympic Peninsula must cross Hood Canal Bridge or US 101 south.
    if (pair === "kitsap|olympicNorth") {
      if (!CHOKEPOINTS.hoodCanalBridge.test(via) && !/US 101/i.test(via)) return false;
    }
    return true;
  }

  function parsePlacesIndex(index) {
    if (!index || typeof index !== "object") return [];
    var out = [];
    var groups = [
      ["t", "town"],
      ["l", "lake"],
      ["r", "river"]
    ];
    for (var g = 0; g < groups.length; g++) {
      var rows = index[groups[g][0]];
      var kind = groups[g][1];
      if (!Array.isArray(rows)) continue;
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!Array.isArray(row) || row.length < 3) continue;
        if (typeof row[0] !== "string" || !Number.isFinite(row[1]) || !Number.isFinite(row[2])) continue;
        out.push({ name: row[0], kind: kind, lat: row[1], lon: row[2] });
      }
    }
    return out;
  }

  function localIslandMinutes(p, q) {
    var raw = (111 * Math.abs(p.lat - q.lat) + 75 * Math.abs(p.lon - q.lon)) / 0.6;
    return Math.min(25, Math.ceil(raw / 5) * 5);
  }

  function terminalApproach(point, terminal, baseEstimate) {
    if (terminal.islandZone) {
      var rec = ferryOnlyRecord(point);
      if (!rec || (rec.id !== terminal.islandZone && rec.ferryGroup !== terminal.islandZone)) return null;
      return {
        minutes: localIslandMinutes(point, terminal),
        via: ""
      };
    }
    // Same terminal point (within ~150m): zero approach overhead.
    if (Math.abs(point.lat - terminal.lat) < 0.0015 && Math.abs(point.lon - terminal.lon) < 0.002) {
      return { minutes: 0, via: "" };
    }
    return baseEstimate(point, terminal);
  }

  function createDriveAdapter(options) {
    var opts = options || {};
    var baseDrive = opts.baseDrive || root.SalishDrive;
    var baseEstimate = baseDrive && typeof baseDrive.estimate === "function"
      ? baseDrive.estimate.bind(baseDrive)
      : null;
    var defaultAllowFerry = !!opts.allowFerry;
    var defaultWinter = !!opts.winter || isWinterDate(opts.date);

    // Build offline lookup table from wa_places_index.json + SalishTowns.
    var placeList = [];
    var seenTyped = new Set();
    var byName = new Map();
    function register(item) {
      if (!item || !item.name || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)) return;
      var key = item.name.trim().toLowerCase();
      var typedKey = (item.kind || "place") + ":" + key;
      if (!seenTyped.has(typedKey)) {
        seenTyped.add(typedKey);
        placeList.push(item);
      }
      if (!byName.has(key)) {
        byName.set(key, item);
      }
    }
    parsePlacesIndex(opts.placesIndex).forEach(register);
    var townsSrc = Array.isArray(opts.towns) ? opts.towns : (Array.isArray(root.SalishTowns) ? root.SalishTowns : []);
    townsSrc.forEach(function (t) {
      if (Array.isArray(t) && t.length >= 3) {
        register({ name: t[0], kind: "town", lat: t[1], lon: t[2] });
      }
    });

    function lookupPlace(input) {
      if (isValidPoint(input)) return input;
      if (typeof input === "string") {
        return byName.get(input.trim().toLowerCase()) || null;
      }
      return null;
    }

    function listPlaces(kind) {
      if (!kind) return placeList.slice();
      return placeList.filter(function (p) { return p.kind === kind; });
    }

    function computeFerryCandidate(fromPt, toPt, winterEnabled) {
      if (!baseEstimate) return null;
      var best = null;
      for (var i = 0; i < WSF_ROUTES.length; i++) {
        var r = WSF_ROUTES[i];
        var ferryMin = applyFerryFloor(r.floorMinutes);
        var dirs = [[r.a, r.b], [r.b, r.a]];
        for (var d = 0; d < dirs.length; d++) {
          var leg1 = terminalApproach(fromPt, dirs[d][0], baseEstimate);
          var leg2 = terminalApproach(toPt, dirs[d][1], baseEstimate);
          if (!leg1 || !leg2) continue;
          var leg1Win = leg1.minutes > 0 ? applyWinterPassFloor(leg1, winterEnabled) : { minutes: 0, via: "", winterApplied: false };
          var leg2Win = leg2.minutes > 0 ? applyWinterPassFloor(leg2, winterEnabled) : { minutes: 0, via: "", winterApplied: false };
          var total = Math.max(WSF_FERRY_FLOOR_MIN, roundUp5(leg1Win.minutes + ferryMin + leg2Win.minutes));
          var via = mergeVia(leg1Win.via, [r.label, leg2Win.via]);
          if (!best || total < best.minutes) {
            best = {
              minutes: total,
              via: via,
              mode: "ferry",
              barriers: listBarriers(via),
              winterApplied: !!(leg1Win.winterApplied || leg2Win.winterApplied),
              ferryFloorApplied: true
            };
          }
        }
      }
      return best;
    }

    function estimateWithBarriers(from, to, callOpts) {
      if (!baseEstimate) return null;
      var fromPt = lookupPlace(from);
      var toPt = lookupPlace(to);
      if (!isValidPoint(fromPt) || !isValidPoint(toPt)) return null;

      var cOpts = callOpts || {};
      var allowFerry = cOpts.allowFerry !== undefined ? !!cOpts.allowFerry : defaultAllowFerry;
      var winterEnabled = cOpts.winter !== undefined
        ? !!cOpts.winter
        : (cOpts.date !== undefined ? isWinterDate(cOpts.date) : defaultWinter);

      var rawRoad = baseEstimate(fromPt, toPt);
      var roadCandidate = null;
      if (rawRoad && verifyRoadBarriers(fromPt, toPt, rawRoad)) {
        var adjusted = applyWinterPassFloor(rawRoad, winterEnabled);
        roadCandidate = {
          minutes: adjusted.minutes,
          via: adjusted.via,
          mode: "road",
          barriers: listBarriers(adjusted.via),
          winterApplied: adjusted.winterApplied,
          ferryFloorApplied: false
        };
      }

      if (!allowFerry) return roadCandidate;

      var ferryCandidate = computeFerryCandidate(fromPt, toPt, winterEnabled);
      if (!roadCandidate) return ferryCandidate;
      if (!ferryCandidate) return roadCandidate;
      return ferryCandidate.minutes < roadCandidate.minutes ? ferryCandidate : roadCandidate;
    }

    // Drop-in signature & shape for site/drive-screen.js and site/finder.js.
    function estimate(from, to, callOpts) {
      var detail = estimateWithBarriers(from, to, callOpts);
      if (!detail) return null;
      return { minutes: detail.minutes, via: detail.via };
    }

    return {
      estimate: estimate,
      estimateWithBarriers: estimateWithBarriers,
      lookupPlace: lookupPlace,
      listPlaces: listPlaces,
      isWinterDate: isWinterDate,
      CONSTANTS: {
        WSF_FERRY_FLOOR_MIN: WSF_FERRY_FLOOR_MIN,
        WINTER_PASS_MONTHS: WINTER_PASS_MONTHS.slice(),
        WINTER_PASS_FLOORS: WINTER_PASS_FLOORS
      }
    };
  }

  var api = {
    createDriveAdapter: createDriveAdapter,
    applyFerryFloor: applyFerryFloor,
    applyWinterPassFloor: applyWinterPassFloor,
    isWinterDate: isWinterDate,
    parsePlacesIndex: parsePlacesIndex,
    verifyRoadBarriers: verifyRoadBarriers,
    listBarriers: listBarriers,
    CONSTANTS: {
      WSF_FERRY_FLOOR_MIN: WSF_FERRY_FLOOR_MIN,
      WINTER_PASS_MONTHS: WINTER_PASS_MONTHS.slice(),
      WINTER_PASS_FLOORS: WINTER_PASS_FLOORS,
      WSF_ROUTES: WSF_ROUTES
    }
  };

  if (root) root.SalishTravelBarriers = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
