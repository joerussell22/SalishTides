// One map visit, one current intent. The host owns navigation, map layers and storage.
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    var api = root.SalishMapIntent = factory();
    if (!root.document || !root.document.getElementById("map")) return;
    var intent = root.SalishIntent = api.create();
    function resume(back) {
      var opts = {path:root.location.pathname, historyState:root.history.state, back:back};
      try {
        var store = root.localStorage || localStorage;
        opts.storedActivity = store.getItem("st_activity");
        opts.storedWater = store.getItem("st_water");
        opts.storedAccess = store.getItem("st_access");
      } catch (e) {}
      try { if (back) opts.legacy = root.sessionStorage.getItem("st_return_selection"); } catch (e) {}
      intent.begin(root.location.search, opts);
    }
    var nav = root.performance && root.performance.getEntriesByType("navigation")[0];
    resume(!!(nav && nav.type === "back_forward"));
    root.addEventListener("popstate", function () { resume(true); });
    root.addEventListener("salish:card-close", function (e) {
      var d = e && e.detail;
      intent.clearPlace(d && d.area ? { area: d.area } : null);
    });
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var allowed = {
    activity: "all shore boat rivers crab clam",
    water: "fresh salt",
    access: "shore boat",
    view: "live seasons",
    mode: "shore pier boat clam-beach",
    target: "salmon coho chinook shellfish crab steelhead lake-trout walleye halibut",
    month: "jan feb mar apr may jun jul aug sep oct nov dec",
    skill: "first-day weekend seasoned pro",
    area: "edmonds kingston poulsbo golden-gardens ballard silverdale alki bremerton des-moines vashon dash-point point-defiance neah-bay westport potholes-reservoir potholes-state-park glen-williams medicare-beach crab-creek-potholes"
  };
  var aliases = { pier:"shore", "clam-beach":"clam", clams:"clam", shellfish:"clam", oyster:"clam",
    "rivers-lakes":"rivers", river:"rivers", lakes:"rivers", lake:"rivers", freshwater:"rivers", crabbing:"crab" };
  function valid(key, value) {
    if (typeof value !== "string") return null;
    var v = value.trim().toLowerCase();
    if (key === "activity" && Object.hasOwn(aliases, v)) v = aliases[v];
    if (key === "view" && (v === "season" || v === "species")) v = "seasons";
    if (key === "area" && /^ma-(?:[1-9]|1[0-3]|[28]-[12])$/.test(v)) return v;
    return allowed[key].split(" ").includes(v) ? v : null;
  }
  function once(q, k) { var list = q.getAll(k); return list.length === 1 ? list[0] : null; }
  // The activity remains the layer preset consumed by older clients. An inland
  // bank or boat preference must never turn the marine layers back on.
  function filters(activity, water, access) {
    activity = valid("activity", activity) || "all";
    water = valid("water", water);
    access = valid("access", access);
    if (water && !access) access = valid("access", activity);
    if (access && !water && activity === "rivers") water = "fresh";
    if (water === "fresh") activity = "rivers";
    else if (access) activity = access;
    else if (water === "salt" && activity === "rivers") activity = "all";
    var result = {activity:activity};
    if (water) result.water = water;
    if (access) result.access = access;
    return result;
  }
  var freshAreas = ["potholes-reservoir", "potholes-state-park", "glen-williams", "medicare-beach", "crab-creek-potholes"];
  var bootDupKeys = ["date", "date_status", "area", "mode", "target", "month", "skill", "activity", "water", "access", "view", "kind", "spot", "at", "overview", "raster", "from_map", "utm"];
  var monthsList = allowed.month.split(" ");
  function validForecast(raw) {
    return /^\d{13}$/.test(String(raw || "")) && +raw >= Date.UTC(2000, 0) && +raw < Date.UTC(2100, 0) ? String(raw) : null;
  }
  function validIsoDate(raw) {
    if (typeof raw !== "string" || !/^20\d\d-\d\d-\d\d$/.test(raw)) return null;
    var d = new Date(raw + "T00:00:00Z");
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== raw) return null;
    return { date: raw, month: monthsList[d.getUTCMonth()] };
  }
  function parseDateQuery(search) {
    var q = search instanceof URLSearchParams
      ? search
      : new URLSearchParams(typeof search === "string" ? search.split("#")[0] : "");
    var dates = q.getAll("date");
    var statuses = q.getAll("date_status");
    var unverifiedFlag = statuses.some(function (s) { return typeof s === "string" && s.trim().toLowerCase() === "unverified"; });
    if (dates.length > 0) {
      if (dates.length > 1) return Object.freeze({ state: "unverified", reason: "invalid_date", date: null, month: null, conflict: false });
      var raw = dates[0];
      if (raw === "") return Object.freeze({ state: "unverified", reason: "missing_date", date: null, month: null, conflict: false });
      var parsed = validIsoDate(raw);
      if (!parsed || unverifiedFlag) return Object.freeze({ state: "unverified", reason: "invalid_date", date: null, month: null, conflict: false });
      var months = q.getAll("month");
      if (months.length > 1) return Object.freeze({ state: "unverified", reason: "invalid_date", date: null, month: null, conflict: true });
      if (months.length === 1) {
        var m = valid("month", months[0]);
        if (m && m !== parsed.month) return Object.freeze({ state: "unverified", reason: "invalid_date", date: null, month: null, conflict: true });
      }
      return Object.freeze({ state: "valid", date: parsed.date, month: parsed.month });
    }
    if (unverifiedFlag) return Object.freeze({ state: "unverified", reason: "invalid_date", date: null, month: null, conflict: false });
    return Object.freeze({ state: "absent", date: null, month: null });
  }
  function needsBootSanitize(search) {
    var q = search instanceof URLSearchParams
      ? search
      : new URLSearchParams(typeof search === "string" ? search.split("#")[0] : "");
    if (parseDateQuery(q).state === "unverified") return true;
    for (var i = 0; i < bootDupKeys.length; i++) {
      if (q.getAll(bootDupKeys[i]).length > 1) return true;
    }
    if (valid("water", once(q, "water")) === "fresh") {
      var a = valid("activity", once(q, "activity")) || valid("activity", once(q, "mode"));
      if (a === "crab" || a === "clam") return true;
    }
    return false;
  }
  function reconcileContext(currentState, placeCtx) {
    var cur = filters(currentState && currentState.activity, currentState && currentState.water, currentState && currentState.access);
    var curWater = cur.water || (cur.activity === "rivers" ? "fresh" : null);
    var curMethod = cur.access || (["shore", "boat", "crab", "clam"].includes(cur.activity) ? cur.activity : null);
    var placeWater = valid("water", placeCtx && placeCtx.water);
    var placeAccess = Array.isArray(placeCtx && placeCtx.access)
      ? placeCtx.access.map(function (v) { return valid("activity", v); }).filter(Boolean)
      : null;
    var compatible = !curMethod || (placeAccess !== null && placeAccess.includes(curMethod));
    var nextWater = curWater;
    if (placeWater) {
      if (curWater && curWater !== placeWater) nextWater = placeWater;
      else if (!curWater && (!compatible || (placeCtx && placeCtx.forceWater))) nextWater = placeWater;
    }
    var nextMethod = curMethod && compatible ? curMethod : null;
    var passAccess = (nextMethod === "shore" || nextMethod === "boat") && (nextWater || cur.access) ? nextMethod : null;
    var next = filters(
      nextMethod || (nextWater === "fresh" ? "rivers" : "all"),
      nextWater,
      passAccess
    );
    var placeArea = valid("area", placeCtx && placeCtx.area);
    var effWater = nextWater || placeWater;
    if (placeArea) {
      next.area = placeArea;
    } else if (currentState && currentState.area) {
      var isFreshArea = freshAreas.includes(currentState.area);
      if ((effWater === "salt" && isFreshArea) || (effWater === "fresh" && !isFreshArea) ||
          (isFreshArea && placeCtx && placeCtx.kind === "water")) {
        next.area = null;
      }
    }
    return next;
  }
  function sanitizeSearch(search, opts) {
    opts = opts || {};
    var dropKeys = Array.isArray(opts.dropKeys) ? opts.dropKeys : [];
    var dropArea = typeof opts.dropArea === "string" ? valid("area", opts.dropArea) : null;
    var q = search instanceof URLSearchParams
      ? search
      : new URLSearchParams(typeof search === "string" ? search.split("#")[0] : "");
    var di = parseDateQuery(q);
    var keepSpot = !dropKeys.includes("spot") && !dropKeys.includes("kind");
    var pubRef = keepSpot ? spot(q) : null;
    var out = new URLSearchParams();
    var seen = Object.create(null);
    var order = [];
    q.forEach(function (_v, k) {
      if (!seen[k]) { seen[k] = true; order.push(k); }
    });
    var dateDone = false;
    order.forEach(function (k) {
      if (dropKeys.includes(k)) return;
      if (Object.hasOwn(allowed, k)) {
        if (k === "month" && di.state === "unverified") return;
        var v = valid(k, once(q, k));
        if (k === "area" && dropArea && v === dropArea) return;
        if (v) out.set(k, v);
      } else if (k === "date" || k === "date_status") {
        if (dateDone) return;
        dateDone = true;
        if (di.state === "valid") out.set("date", di.date);
        else if (di.state === "unverified") out.set("date_status", "unverified");
      } else if (k === "at") {
        var at = validForecast(once(q, "at"));
        if (at) out.set("at", at);
      } else if (k === "overview") {
        if (once(q, "overview") === "wa") out.set("overview", "wa");
      } else if (k === "raster") {
        if (once(q, "raster") === "1") out.set("raster", "1");
      } else if (k === "kind") {
        if (pubRef && pubRef.kind) out.set("kind", pubRef.kind);
      } else if (k === "spot") {
        if (pubRef) {
          if (q.has("kind") && pubRef.kind) out.set("spot", pubRef.id);
          else if (pubRef.kind && pubRef.kind !== "place") out.set("spot", pubRef.kind + ":" + pubRef.id);
          else out.set("spot", pubRef.id);
        }
      }
    });
    if (out.get("water") === "fresh" && (out.get("activity") === "crab" || out.get("activity") === "clam")) {
      out.set("activity", "rivers");
      out.delete("mode");
    }
    if (out.get("mode") === "pier" && out.get("water") === "fresh") out.delete("mode");
    var s = out.toString();
    return s ? "?" + s : "";
  }
  function reconcileSearch(search, state, reconciled, placeCtx) {
    var base = sanitizeSearch(search, { dropKeys: placeCtx ? ["spot", "kind"] : [] });
    var q = new URLSearchParams(base);
    ["activity", "water", "access"].forEach(function (k) {
      var v = state && valid(k, state[k]);
      if (v) q.set(k, v); else q.delete(k);
    });
    if (state && state.view === "seasons") q.set("view", "seasons"); else q.delete("view");
    // Drop incompatible mode when access is unresolved or water switched.
    var curMode = valid("mode", once(q, "mode"));
    if (curMode) {
      var method = (state && (state.access || (state.activity === "rivers" ? null : state.activity))) || null;
      var keepMode = (curMode === "pier" && method === "shore" && (!state || state.water !== "fresh")) ||
        (curMode === "shore" && method === "shore") ||
        (curMode === "boat" && method === "boat") ||
        (curMode === "clam-beach" && method === "clam");
      if (!keepMode) q.delete("mode");
    } else {
      q.delete("mode");
    }
    // Persist canonical public place ID & kind (or canonical area for reference panels). Never write private/coord refs.
    if (placeCtx && placeCtx.kind === "area") {
      q.delete("spot");
      q.delete("kind");
      var safeArea = valid("area", placeCtx.area || placeCtx.id);
      if (safeArea) q.set("area", safeArea);
    } else if (placeCtx && placeCtx.id) {
      var pubRef = request(placeCtx.kind || null, placeCtx.id);
      if (pubRef && pubRef.kind) {
        q.set("kind", pubRef.kind);
        q.set("spot", pubRef.id);
      } else {
        q.delete("spot");
        q.delete("kind");
      }
    }
    if (reconciled && Object.hasOwn(reconciled, "area")) {
      var recArea = valid("area", reconciled.area);
      if (recArea) q.set("area", recArea);
      else q.delete("area");
    }
    var out = q.toString();
    return out ? "?" + out : "";
  }
  function clearPlaceFromSearch(search, dropArea) {
    return sanitizeSearch(search, { dropKeys: ["spot", "kind"], dropArea: dropArea });
  }
  function pinEligibility(pin, filterState) {
    var f = filters(filterState && filterState.activity, filterState && filterState.water, filterState && filterState.access);
    var reqWater = f.water || (f.activity === "rivers" ? "fresh" : (f.activity === "crab" || f.activity === "clam") ? "salt" : null);
    var reqAccess = f.access || (["shore", "boat", "crab", "clam"].includes(f.activity) ? f.activity : null);
    var pinWater = valid("water", pin && pin.water);
    var pinAccess = Array.isArray(pin && pin.access) ? pin.access : null;
    var isRef = !!(pin && pin.reference);
    if (reqWater && pinWater && pinWater !== reqWater) return { visible: false, match: "none" };
    if (reqAccess === "crab" || reqAccess === "clam") {
      if (pinAccess && pinAccess.includes(reqAccess)) return { visible: true, match: isRef ? "reference" : "access" };
      return { visible: false, match: "none" };
    }
    if (!reqAccess) return { visible: true, match: isRef ? "reference" : "access" };
    if (pinAccess && pinAccess.includes(reqAccess)) return { visible: true, match: isRef ? "reference" : "access" };
    if (isRef && !pinAccess) return { visible: true, match: "reference" };
    return { visible: false, match: "none" };
  }
  function activityPlan(plan, activity, choice) {
    var p = Object.assign({}, plan);
    delete p.water; delete p.access;
    Object.assign(p, filters(activity, choice && choice.water, choice && choice.access));
    activity = p.access || p.activity;
    if (activity === "shore") p.mode = (p.mode === "pier" && p.water !== "fresh") ? "pier" : "shore";
    else if (activity === "boat") p.mode = "boat";
    else if (activity === "clam") p.mode = "clam-beach";
    else delete p.mode;
    return Object.freeze(p);
  }
  function planFrom(q, opts) {
    var p = {};
    Object.keys(allowed).forEach(function (k) {
      var v = valid(k, once(q, k));
      if (v) p[k] = v;
    });
    // The planning day is a Washington calendar label. Never set the live clock.
    // Invalid, empty, duplicate, or month-conflicting dates stay visibly unverified.
    var dateInfo = parseDateQuery(q);
    if (dateInfo.state === "valid") {
      p.date = dateInfo.date;
      p.month = dateInfo.month;
    } else if (dateInfo.state === "unverified") {
      delete p.date;
      delete p.month;
      p.dateStatus = "unverified";
    }
    // Reject mixed freshwater + shellfish activity context.
    if (p.water === "fresh" && (p.activity === "crab" || p.activity === "clam")) {
      p.activity = "rivers";
      delete p.mode;
    }
    var at = validForecast(once(q, "at"));
    if (at) p.at = at;
    if (once(q, "overview") === "wa") p.overview = "wa";
    if (once(q, "raster") === "1") p.raster = "1";
    p.view = p.view || "live";
    var activity = p.activity || valid("activity", once(q, "mode"));
    if (activity || p.water || p.access) return activityPlan(p, activity, p);
    var restored = opts.back && opts.historyState && opts.historyState.stModes;
    return restored ? activityPlan(p, restored.activity, restored) :
      activityPlan(p, opts.storedActivity, {water:opts.storedWater, access:opts.storedAccess});
  }
  // A syntactically valid request is never a publishable ID until resolve() checks the public catalogue.
  function request(kind, id) {
    if (kind !== null && !["hole","place","station","water"].includes(kind)) return null;
    if (typeof id !== "string" || !id || id.length > 120 || id !== id.trim()) return null;
    if (/(?:waypoint|(?:^|[^a-z])(?:wp|private|pin|gps|lat|lon|lng)(?:[^a-z]|$)|[+-]?\d+\.\d+\s*[,/ ]\s*[+-]?\d+\.\d+)/i.test(id)) return null;
    if (/^(?:launch|pier|beach):/.test(id)) {
      if (kind && kind !== "place") return null;
      kind = "place";
      if (!/^(?:launch|pier|beach):[\p{L}\p{M}0-9:_./ ()\[\]'\u2019,&#-]+$/u.test(id)) return null;
    } else if (kind === "place" || !/^[A-Za-z0-9][A-Za-z0-9:_./ -]*$/.test(id)) return null;
    return Object.freeze({kind:kind, id:id});
  }
  function ref(v) {
    return v && v.private !== true && v.public !== false && typeof v.kind === "string" ? request(v.kind, v.id) : null;
  }
  function spot(q) {
    var id = once(q, "spot"), kind = once(q, "kind");
    if (!id || (q.has("kind") && !kind)) return null;
    var prefix = /^(hole|place|water|station):(.+)$/.exec(id);
    if (prefix && !kind) return request(prefix[1], prefix[2]);
    return request(kind, id);
  }
  function entryCamera(c, path) {
    if (!c || c.path !== path || ![c.lon,c.lat,c.zoom,c.bearing,c.pitch].every(Number.isFinite) ||
        Math.abs(c.lon) > 180 || Math.abs(c.lat) > 85.051129 || c.zoom < 6 || c.zoom > 17 ||
        Math.abs(c.bearing) > 180 || c.pitch < 0 || c.pitch > 60) return null;
    return Object.freeze({lon:c.lon,lat:c.lat,zoom:c.zoom,bearing:c.bearing,pitch:c.pitch});
  }
  function parse(search, opts) {
    opts = opts || {};
    var query = typeof search === "string" ? search.split("#")[0] : "";
    var q = new URLSearchParams(query), p = planFrom(q, opts);
    var h = opts.historyState || {}, path = opts.path && opts.path + query;
    var camera = opts.back === true && path ? entryCamera(h.stMapCamera, path) : null;
    var r = null;
    if (camera) {
      r = ref(h.stMapCard);
      // Only the caller can supply the session alias. Never read it from a URL or localStorage.
      if (!Object.hasOwn(h, "stMapCard") && opts.legacy) {
        var l = opts.legacy;
        try { if (typeof l === "string") l = JSON.parse(l); } catch (e) { l = null; }
        if (l && l.path === path) r = ref(l);
      }
    } else r = spot(q);
    // Reject mixed spot + incompatible area context (canonical spot wins).
    if (r && p.area) {
      var isFreshSpot = r.kind === "water", isFreshArea = freshAreas.includes(p.area);
      if (isFreshSpot !== isFreshArea || (r.kind === "hole" && p.area !== r.id)) {
        var cleanPlan = Object.assign({}, p);
        delete cleanPlan.area;
        p = Object.freeze(cleanPlan);
      }
    }
    return Object.freeze({plan:p, request:r, camera:camera,
      source:camera ? "back" : r ? "spot" : p.area ? "area" : "none"});
  }
  function create() {
    var revision = 0, now, selected = null, activePlace = null;
    function advance(fields) {
      now = Object.freeze(Object.assign({}, fields, {revision:++revision}));
      return now;
    }
    function current(t) { return t === now; }
    function allowedDepth(p) { return p.activity !== "clam" && p.activity !== "rivers"; }
    function normalizeActivePlace(placeCtx, pubRef) {
      if (!placeCtx || typeof placeCtx !== "object") return null;
      var kind = placeCtx.kind === "area" ? "area" : (pubRef && pubRef.kind) || null;
      var id = placeCtx.kind === "area" ? valid("area", placeCtx.area || placeCtx.id) : (pubRef && pubRef.id) || null;
      if (!kind || !id) return null;
      var water = valid("water", placeCtx.water);
      var access = Array.isArray(placeCtx.access)
        ? Object.freeze(placeCtx.access.map(function (v) { return valid("activity", v); }).filter(Boolean))
        : null;
      var area = valid("area", placeCtx.area) || (kind === "area" ? id : null);
      return Object.freeze({ kind: kind, id: id, area: area, water: water, access: access, reference: !!placeCtx.reference });
    }
    function begin(search, opts) {
      var t = parse(search, opts);
      selected = null;
      activePlace = null;
      return advance(Object.assign({}, t, {depth:allowedDepth(t.plan), species:null}));
    }
    function clearPlace(opts) {
      selected = null;
      activePlace = null;
      var p = now.plan;
      var dropArea = opts && typeof opts.area === "string" ? valid("area", opts.area) : null;
      if (dropArea && p.area === dropArea) {
        var nextPlan = Object.assign({}, p);
        delete nextPlan.area;
        p = Object.freeze(nextPlan);
      }
      return advance(Object.assign({}, now, { plan: p, source: p.area ? "area" : "none", request: null, camera: null }));
    }
    function activity(value, choice) {
      var a = valid("activity", value);
      if (!a) return null;
      var p = activityPlan(now.plan, a, choice || (a === now.plan.activity && now.plan));
      var keepPlace = !!(activePlace && pinEligibility(activePlace, p).visible &&
        (activePlace.kind === "area" || selected));
      if (keepPlace) {
        if (activePlace.kind === "area") {
          selected = null;
          return advance({ plan: p, source: p.area ? "area" : "none", request: null, camera: null, depth: allowedDepth(p), species: null });
        }
        return advance({ plan: p, source: "spot", request: selected, camera: null, depth: allowedDepth(p), species: null });
      }
      selected = null;
      var dropArea = activePlace && activePlace.kind === "area" ? activePlace.area : null;
      activePlace = null;
      if (p.area) {
        var isFreshArea = freshAreas.includes(p.area);
        var effW = p.water || (p.activity === "rivers" ? "fresh" : (p.activity === "crab" || p.activity === "clam") ? "salt" : null);
        if ((dropArea && p.area === dropArea) || (effW === "salt" && isFreshArea) || (effW === "fresh" && !isFreshArea)) {
          var cleanP = Object.assign({}, p);
          delete cleanP.area;
          p = Object.freeze(cleanP);
        }
      }
      return advance({plan:p, source:"none", request:null, camera:null, depth:allowedDepth(p), species:null});
    }
    function select(v) {
      var r = ref(v);
      if (!r) return null;
      selected = null;
      activePlace = null;
      return advance({plan:now.plan, source:"spot", request:r, camera:null, depth:now.depth, species:null});
    }
    function syncPlace(placeCtx) {
      if (!placeCtx || typeof placeCtx !== "object") return now;
      var next = reconcileContext(now.plan, placeCtx);
      var p = Object.assign({}, now.plan);
      delete p.water; delete p.access; delete p.mode;
      p.activity = next.activity;
      if (next.water) p.water = next.water;
      if (next.access) p.access = next.access;
      var method = p.access || p.activity;
      if (method === "shore") p.mode = (now.plan.mode === "pier" && p.water !== "fresh") ? "pier" : "shore";
      else if (method === "boat") p.mode = "boat";
      else if (method === "clam") p.mode = "clam-beach";
      if (Object.hasOwn(next, "area")) {
        if (next.area) p.area = next.area;
        else delete p.area;
      }
      var nextSelected = null, nextRequest = null, nextSource = p.area ? "area" : "none";
      if (placeCtx.kind === "area") {
        activePlace = normalizeActivePlace(placeCtx, null);
      } else if (placeCtx.id) {
        var pubRef = request(placeCtx.kind || null, placeCtx.id);
        if (pubRef && pubRef.kind) {
          nextSelected = pubRef;
          nextRequest = pubRef;
          activePlace = normalizeActivePlace(placeCtx, pubRef);
          nextSource = "spot";
        } else {
          activePlace = null;
        }
      } else {
        activePlace = null;
      }
      selected = nextSelected;
      var nextPlan = Object.freeze(p);
      return advance(Object.assign({}, now, { plan: nextPlan, source: nextSource, request: nextRequest, depth: allowedDepth(nextPlan) }));
    }
    // Resolve only against the complete public inventory. An untyped ID must be unique across kinds.
    function resolve(t, publicRefs) {
      if (!current(t) || !t.request || selected || !Array.isArray(publicRefs)) return null;
      var result = null;
      for (var i = 0; i < publicRefs.length; i++) {
        var v = publicRefs[i];
        if (!v || v.id !== t.request.id || (t.request.kind && v.kind !== t.request.kind)) continue;
        var checked = ref(v);
        if (!checked) continue;
        if (result) return null;
        result = checked;
      }
      if (current(t)) selected = result;
      return current(t) ? result : null;
    }
    function contours(on) {
      return advance(Object.assign({}, now, {depth:on === true && allowedDepth(now.plan), species:null}));
    }
    function target(id) {
      if (!now.depth || typeof id !== "string" || !/^[a-z][a-z0-9-]{0,63}$/.test(id)) return null;
      return advance(Object.assign({}, now, {species:id}));
    }
    function highlight(t, id, feet) {
      if (!current(t) || !t.depth || !t.species || t.species !== id || !Array.isArray(feet) ||
          feet.length !== 2 || !feet.every(Number.isFinite) || feet[0] < 0 || feet[0] >= feet[1]) return null;
      return Object.freeze(feet.slice());
    }
    function query() {
      var q = new URLSearchParams();
      Object.keys(allowed).forEach(function (k) { if (now.plan[k]) q.set(k, now.plan[k]); });
      if (now.plan.date) q.set("date", now.plan.date);
      else if (now.plan.dateStatus === "unverified") q.set("date_status", "unverified");
      if (now.plan.at) q.set("at", now.plan.at);
      if (now.plan.overview === "wa") q.set("overview", "wa");
      if (now.plan.raster === "1") q.set("raster", "1");
      if (selected) { q.set("kind", selected.kind); q.set("spot", selected.id); }
      return "?" + q.toString();
    }
    begin("");
    return {begin:begin, current:current, read:function () { return now; }, activePlace:function () { return activePlace; },
      activity:activity, select:select, syncPlace:syncPlace, clearPlace:clearPlace,
      clear:function () { return begin(""); }, resolve:resolve, contours:contours, target:target, highlight:highlight, query:query};
  }
  return Object.freeze({parse:parse, create:create, filters:filters, parseDateQuery:parseDateQuery, needsBootSanitize:needsBootSanitize, sanitizeSearch:sanitizeSearch, reconcileContext:reconcileContext, reconcileSearch:reconcileSearch, clearPlaceFromSearch:clearPlaceFromSearch, pinEligibility:pinEligibility});
});
