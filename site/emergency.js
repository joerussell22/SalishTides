/* Strict canonical WDFW emergency-rule scoping, PT inclusive dates, and fail-closed gating.
 *
 * Exports window.SalishEmergency (also attached to globalThis) for:
 *   - site/recon.js (minimal emergency hook on Recon cards)
 *   - site/finder.js (Atlas Trip Finder integration via evaluate / canShowOpen / summarizeForFinder)
 *
 * Advisory/gating helper only. Absence of a notice never establishes permission to fish.
 */
(function (root) {
  "use strict";

  var FEED_URL = "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss";
  var SOURCE_URL = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var MAX_AGE_MS = 24 * 60 * 60 * 1000; // strictly < 24h required
  var UNVERIFIED_COPY = "Emergency rules unverified \u2014 check WDFW \u2197";
  var UNAVAILABLE_COPY = "Emergency status unavailable \u2014 check WDFW Emergency Rules \u2197 now";
  var ACTIVE_COPY = "Emergency rule active \u2014 check WDFW \u2197";
  var SCHEDULED_COPY = "Scheduled rule change";
  var COVERAGE_COPY = "Some WDFW notices have unresolved locations or dates. Verify the rules for this water.";
  var DATE_UNVERIFIED_COPY = "Trip date is invalid or unverified \u2014 rules could not be checked for that day.";
  var MONTHS_SHORT = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  var MA_ORDER = ["1", "2", "2-1", "2-2", "3", "4", "5", "6", "7", "8-1", "8-2", "9", "10", "11", "12", "13"];
  var MA_INDEX = Object.create(null);
  for (var i = 0; i < MA_ORDER.length; i++) MA_INDEX[MA_ORDER[i]] = i;

  var MA_TOKEN_SRC = "(?:(?:2|8)-[12]|1[0-3]|[1-9])";
  var MA_RANGE_SEP_SRC = "(?:\\bthrough\\b|\\bthru\\b|\\bto\\b|\\u2013|\\u2014)";
  var MA_PHRASE_RE = new RegExp(
    "\\b(?:marine areas?|ma)\\s*#?\\s*(?<![\\d-])(" + MA_TOKEN_SRC + "(?![\\d-])(?:\\s*(?:,\\s*and\\b|,|/|&|\\band\\b|" + MA_RANGE_SEP_SRC + ")\\s*(?<![\\d-])" + MA_TOKEN_SRC + "(?![\\d-]))*)",
    "gi"
  );
  var MA_SCAN_RE = new RegExp("(?<![\\d-])(" + MA_TOKEN_SRC + ")(?![\\d-])|(" + MA_RANGE_SEP_SRC + ")", "gi");
  var WSR_RE = /\bwsr\s*#?\s*(\d{2}-\d{2}-\d{3})\b/gi;

  var PT_FMT = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });

  var cachedFeed = null;
  var cachedFeedAt = 0;
  var inflightFeed = null;
  var inflightIsReconnect = false;
  var inflightAbort = null;
  var feedGen = 0;
  var FEED_TTL_MS = 5 * 60 * 1000;
  var FEED_TIMEOUT_MS = 10000;
  var feedInvalidated = false;
  var reconnectFailed = false;
  var activeCards = [];
  var lifecycleWired = false;
  var timeWired = false;
  var sweepTimer = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeWdfwUrl(u) {
    try {
      var parsed = new URL(String(u || ""));
      if (parsed.protocol === "https:" && parsed.pathname !== "/" &&
          (parsed.hostname === "wdfw.wa.gov" ||
           (parsed.hostname === "lawfilesext.leg.wa.gov" && parsed.pathname.indexOf("/law/wsr/") === 0))) {
        return parsed.href;
      }
    } catch (e) { /* ignore */ }
    return SOURCE_URL;
  }

  function isDateUnverifiedReason(reason) {
    return reason === "invalid_date" || reason === "missing_date";
  }

  function parseDateSearch(search) {
    if (!search || typeof search !== "string") return { state: "absent", reason: null, date: null };
    try {
      if (root && root.SalishMapIntent && typeof root.SalishMapIntent.parseDateQuery === "function") {
        var parsed = root.SalishMapIntent.parseDateQuery(search);
        if (parsed && (parsed.state === "absent" || parsed.state === "valid" || parsed.state === "unverified")) {
          return {
            state: parsed.state,
            reason: parsed.state === "unverified" ? (parsed.reason || "invalid_date") : null,
            date: parsed.state === "valid" && isValidDateString(parsed.date) ? parsed.date : null
          };
        }
      }
    } catch (e) { /* fall through to local parser */ }
    var q = new URLSearchParams(search);
    var allDates = q.getAll("date");
    var allStatuses = q.getAll("date_status");
    var hasUnverifiedStatus = allStatuses.some(function (v) { return typeof v === "string" && v.trim().toLowerCase() === "unverified"; });
    if (allDates.length === 0) {
      return hasUnverifiedStatus
        ? { state: "unverified", reason: "invalid_date", date: null }
        : { state: "absent", reason: null, date: null };
    }
    if (hasUnverifiedStatus || allDates.length !== 1) {
      return { state: "unverified", reason: "invalid_date", date: null };
    }
    var raw = allDates[0];
    if (raw === "" || !String(raw).trim()) {
      return { state: "unverified", reason: "missing_date", date: null };
    }
    if (!isValidDateString(raw)) {
      return { state: "unverified", reason: "invalid_date", date: null };
    }
    var allMonths = q.getAll("month");
    if (allMonths.length > 1) {
      return { state: "unverified", reason: "invalid_date", date: null };
    }
    if (allMonths.length === 1 && allMonths[0] !== "") {
      var expectedMonth = MONTHS_SHORT[Number(raw.slice(5, 7)) - 1];
      if (String(allMonths[0] || "").trim().toLowerCase() !== expectedMonth) {
        return { state: "unverified", reason: "invalid_date", date: null };
      }
    }
    return { state: "valid", reason: null, date: raw };
  }

  function resolveTripDate(spec, opts) {
    var o = opts && typeof opts === "object" ? opts : {};
    var s = spec && typeof spec === "object" ? spec : null;
    if (Object.prototype.hasOwnProperty.call(o, "targetDate") || Object.prototype.hasOwnProperty.call(o, "tripDate")) {
      var rawOpt = Object.prototype.hasOwnProperty.call(o, "targetDate") ? o.targetDate : o.tripDate;
      if (rawOpt == null || rawOpt === "") return { ok: false, reason: "missing_date", date: null, source: "explicit" };
      var strOpt = String(rawOpt);
      if (!strOpt.trim()) return { ok: false, reason: "missing_date", date: null, source: "explicit" };
      return isValidDateString(strOpt)
        ? { ok: true, reason: null, date: strOpt, source: "explicit" }
        : { ok: false, reason: "invalid_date", date: null, source: "explicit" };
    }
    if (s && (Object.prototype.hasOwnProperty.call(s, "targetDate") || Object.prototype.hasOwnProperty.call(s, "tripDate"))) {
      var rawSpec = Object.prototype.hasOwnProperty.call(s, "targetDate") ? s.targetDate : s.tripDate;
      if (rawSpec == null || rawSpec === "") return { ok: false, reason: "missing_date", date: null, source: "spec" };
      var strSpec = String(rawSpec);
      if (!strSpec.trim()) return { ok: false, reason: "missing_date", date: null, source: "spec" };
      return isValidDateString(strSpec)
        ? { ok: true, reason: null, date: strSpec, source: "spec" }
        : { ok: false, reason: "invalid_date", date: null, source: "spec" };
    }
    if (o.requireTargetDate === true) {
      return { ok: false, reason: "missing_date", date: null, source: "required" };
    }
    if (o.useContext === true) {
      try {
        var search = root && root.location && typeof root.location.search === "string" ? root.location.search : "";
        if (search) {
          var urlParsed = parseDateSearch(search);
          if (urlParsed.state === "unverified") {
            return { ok: false, reason: urlParsed.reason || "invalid_date", date: null, source: "url" };
          }
          if (urlParsed.state === "valid" && urlParsed.date) {
            return { ok: true, reason: null, date: urlParsed.date, source: "url" };
          }
        }
      } catch (e) { /* ignore */ }
      var navPlan = null;
      var intentPlan = null;
      try {
        if (root && root.SalishPlan && typeof root.SalishPlan.get === "function") navPlan = root.SalishPlan.get();
      } catch (e) { navPlan = null; }
      try {
        if (root && root.SalishIntent && typeof root.SalishIntent.read === "function") {
          var intentRead = root.SalishIntent.read();
          intentPlan = intentRead && intentRead.plan ? intentRead.plan : null;
        }
      } catch (e) { intentPlan = null; }
      if ((navPlan && navPlan.dateStatus === "unverified") || (intentPlan && intentPlan.dateStatus === "unverified")) {
        return { ok: false, reason: "invalid_date", date: null, source: "plan" };
      }
      var rawPlanDate = (navPlan && navPlan.date != null && navPlan.date !== "")
        ? navPlan.date
        : (intentPlan && intentPlan.date != null && intentPlan.date !== "" ? intentPlan.date : null);
      if (rawPlanDate != null) {
        var strPlan = String(rawPlanDate);
        if (!strPlan.trim()) return { ok: false, reason: "missing_date", date: null, source: "plan" };
        return isValidDateString(strPlan)
          ? { ok: true, reason: null, date: strPlan, source: "plan" }
          : { ok: false, reason: "invalid_date", date: null, source: "plan" };
      }
      var planMonth = (navPlan && navPlan.month) || (intentPlan && intentPlan.month) || null;
      if (planMonth) {
        var isHomePage = false;
        try { isHomePage = !!(root && root.document && root.document.getElementById && root.document.getElementById("planArea")); } catch (e) {}
        var clockLive = !root || !root.SalishTime || typeof root.SalishTime.live !== "function" || root.SalishTime.live();
        if (!isHomePage && o.viewMs == null && clockLive) {
          return { ok: false, reason: "missing_date", date: null, source: "month_only" };
        }
      }
      if (o.viewMs != null) {
        var viewDay = ptDate(o.viewMs);
        return viewDay
          ? { ok: true, reason: null, date: viewDay, source: "view" }
          : { ok: false, reason: "invalid_date", date: null, source: "view" };
      }
      if (root && root.SalishTime && typeof root.SalishTime.now === "function") {
        var clockDay = ptDate(root.SalishTime.now());
        if (clockDay) return { ok: true, reason: null, date: clockDay, source: "clock" };
        return { ok: false, reason: "invalid_date", date: null, source: "clock" };
      }
    }
    var fallbackNow = o.freshnessNow != null ? Number(o.freshnessNow) : (o.now != null ? Number(o.now) : Date.now());
    var fallbackDay = ptDate(fallbackNow);
    return fallbackDay
      ? { ok: true, reason: null, date: fallbackDay, source: "now" }
      : { ok: false, reason: "invalid_date", date: null, source: "now" };
  }

  function ptDate(nowMs) {
    var ms = nowMs == null ? Date.now() : (typeof nowMs === "string" ? Date.parse(nowMs) : Number(nowMs));
    if (!Number.isFinite(ms)) return null;
    return PT_FMT.format(new Date(ms));
  }

  function isValidDateString(str) {
    if (typeof str !== "string" || !/^20\d\d-\d\d-\d\d$/.test(str)) return false;
    var parts = str.split("-").map(Number);
    var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === str;
  }

  function isFreshTimestamp(iso, nowMs) {
    if (typeof iso !== "string" || !/Z$/.test(iso)) return false;
    var t = Date.parse(iso);
    if (!Number.isFinite(t) || !Number.isFinite(nowMs)) return false;
    var age = nowMs - t;
    return age >= 0 && age < MAX_AGE_MS;
  }

  function normalizeMaCode(raw) {
    if (raw == null) return null;
    var s = String(raw).trim().toLowerCase()
      .replace(/^ma:/, "")
      .replace(/^(?:marine\s+area|ma)\s*#?\s*/i, "");
    if (s === "8" || Object.prototype.hasOwnProperty.call(MA_INDEX, s)) return s;
    return null;
  }

  function normalizeWaterId(raw) {
    if (raw == null) return null;
    var s = String(raw).trim().toLowerCase().replace(/^water:/, "");
    if (!s || s.indexOf("/") >= 0) return null;
    if (!/^[a-z0-9-]+$/.test(s)) return null;
    return s;
  }

  function normalizeReachId(raw, fallbackWaterId) {
    if (raw == null) return null;
    var s = String(raw).trim().toLowerCase();
    if (!s) return null;
    if (/^water:[a-z0-9-]+\/[a-z0-9-]+$/.test(s)) return s;
    if (/^[a-z0-9-]+\/[a-z0-9-]+$/.test(s)) return "water:" + s;
    if (/^[a-z0-9-]+$/.test(s) && fallbackWaterId) {
      return "water:" + fallbackWaterId + "/" + s;
    }
    return null;
  }

  function uniqueSorted(arr) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i];
      if (v && !seen[v]) {
        seen[v] = 1;
        out.push(v);
      }
    }
    return out.sort();
  }

  function isRangeSep(tok) {
    return tok === "through" || tok === "thru" || tok === "to" || tok === "\u2013" || tok === "\u2014";
  }

  function extractMarineAreasFromText(text) {
    var clean = String(text || "").toLowerCase();
    var codes = [];
    var units = [];
    MA_PHRASE_RE.lastIndex = 0;
    var m;
    while ((m = MA_PHRASE_RE.exec(clean)) !== null) {
      var phrase = m[1];
      var tokens = [];
      MA_SCAN_RE.lastIndex = 0;
      var sm;
      while ((sm = MA_SCAN_RE.exec(phrase)) !== null) {
        tokens.push((sm[1] || sm[2]).toLowerCase());
      }
      var idx = 0;
      while (idx < tokens.length) {
        var tok = tokens[idx];
        if (isRangeSep(tok)) {
          idx++;
          continue;
        }
        if (idx + 2 < tokens.length && isRangeSep(tokens[idx + 1])) {
          var endTok = tokens[idx + 2];
          var startKey = tok === "8" ? "8-1" : tok;
          var endKey = endTok === "8" ? "8-2" : (endTok === "2" ? "2-2" : endTok);
          if (Object.prototype.hasOwnProperty.call(MA_INDEX, startKey) &&
              Object.prototype.hasOwnProperty.call(MA_INDEX, endKey) &&
              MA_INDEX[startKey] <= MA_INDEX[endKey]) {
            for (var k = MA_INDEX[startKey]; k <= MA_INDEX[endKey]; k++) {
              codes.push(MA_ORDER[k]);
              units.push("ma:" + MA_ORDER[k]);
            }
            idx += 3;
            continue;
          }
        }
        // Strict MA 8 != 8-1 != 8-2: NEVER silently expand bare MA 8 to 8-1/8-2.
        if (tok === "8") {
          codes.push("8");
          units.push("ma:8");
        } else if (Object.prototype.hasOwnProperty.call(MA_INDEX, tok)) {
          codes.push(tok);
          units.push("ma:" + tok);
        }
        idx++;
      }
    }
    return {
      marine_area_codes: uniqueSorted(codes),
      unit_ids: uniqueSorted(units)
    };
  }

  function asList(val) {
    if (Array.isArray(val)) return val;
    if (val != null && val !== "") return [val];
    return [];
  }

  function normalizeScope(input) {
    if (!input || typeof input !== "object") {
      return {
        unit_ids: [],
        water_ids: [],
        reach_ids: [],
        sub_area_ids: [],
        place_unit_ids: [],
        marine_area_codes: [],
        wsr_numbers: [],
        unresolved: false,
        mapped: false
      };
    }

    var src = input.scope && typeof input.scope === "object" ? input.scope : input;
    var flagsObj = input.flags && typeof input.flags === "object" ? input.flags : null;
    var unresolved = !!(src.unresolved || input.unresolved || src.scope_level === "unverified");

    var unitIds = [];
    var waterIds = [];
    var reachIds = [];
    var subAreaIds = [];
    var placeUnitIds = [];
    var maCodes = [];
    var wsrNumbers = [];

    var rawWaters = asList(src.water_ids).concat(asList(src.water_id), src === input ? [] : asList(input.water_id), asList(input.waterId));
    for (var wi = 0; wi < rawWaters.length; wi++) {
      var wid = normalizeWaterId(rawWaters[wi]);
      if (wid) {
        waterIds.push(wid);
        if (!unresolved) unitIds.push("water:" + wid);
      }
    }

    var uniqueWatersSoFar = uniqueSorted(waterIds);
    var fallbackWater = uniqueWatersSoFar.length === 1 ? uniqueWatersSoFar[0] : null;
    var rawReaches = asList(src.reach_ids).concat(asList(src.reach_id), src === input ? [] : asList(input.reach_id), asList(input.reachId));
    for (var ri = 0; ri < rawReaches.length; ri++) {
      var rid = normalizeReachId(rawReaches[ri], fallbackWater);
      if (rid) {
        reachIds.push(rid);
        unitIds.push(rid);
        var rw = rid.slice(6, rid.indexOf("/"));
        if (rw) waterIds.push(rw);
      }
    }

    var rawSubAreas = asList(src.sub_area_ids).concat(asList(src.sub_area_id), src === input ? [] : asList(input.sub_area_id), asList(input.subArea));
    for (var si = 0; si < rawSubAreas.length; si++) {
      var sub = String(rawSubAreas[si] || "").trim().toLowerCase();
      if (/^ma:(?:(?:2|8)-[12]|1[0-3]|[1-9])\/[a-z0-9-]+$/.test(sub)) {
        subAreaIds.push(sub);
        unitIds.push(sub);
      }
    }

    var partialAreas = [];
    var rawPartial = asList(src.partial_areas).concat(src === input ? [] : asList(input.partial_areas));
    for (var pai = 0; pai < rawPartial.length; pai++) {
      var pa = normalizeMaCode(rawPartial[pai]);
      if (pa) partialAreas.push("ma:" + pa);
    }

    var rawMas = asList(src.marine_area_codes).concat(
      asList(src.marine_area_code),
      src === input ? [] : asList(input.marine_area_code),
      asList(input.marineArea),
      asList(input.marine_area)
    );
    for (var mi = 0; mi < rawMas.length; mi++) {
      var mc = normalizeMaCode(rawMas[mi]);
      if (mc) {
        maCodes.push(mc);
        unitIds.push("ma:" + mc);
      }
    }

    var rawUnits = asList(src.unit_ids).concat(
      asList(src.unit_id),
      src === input ? [] : asList(input.unit_id),
      asList(input.unitId),
      asList(input.unit),
      flagsObj ? asList(flagsObj.units) : []
    );
    for (var ui = 0; ui < rawUnits.length; ui++) {
      var rawU = String(rawUnits[ui] || "").trim().toLowerCase();
      if (!rawU) continue;
      if (rawU.indexOf("ma:") === 0) {
        var rest = rawU.slice(3);
        var slash = rest.indexOf("/");
        var codePart = slash >= 0 ? rest.slice(0, slash) : rest;
        var normMa = normalizeMaCode(codePart);
        if (normMa) {
          if (slash >= 0) {
            // Sub-area (e.g. ma:8-2/tulalip-terminal) is NOT entire ma:8-2!
            var subUnit = "ma:" + normMa + rest.slice(slash);
            subAreaIds.push(subUnit);
            unitIds.push(subUnit);
          } else {
            // Strict MA 8 != 8-1 != 8-2: never expand bare 8.
            maCodes.push(normMa);
            unitIds.push("ma:" + normMa);
          }
        }
      } else if (rawU.indexOf("water:") === 0) {
        if (rawU.indexOf("/") >= 0) {
          var normR = normalizeReachId(rawU, null);
          if (normR) {
            reachIds.push(normR);
            unitIds.push(normR);
            waterIds.push(normR.slice(6, normR.indexOf("/")));
          }
        } else {
          var normW = normalizeWaterId(rawU);
          if (normW) {
            waterIds.push(normW);
            if (!unresolved) unitIds.push("water:" + normW);
          }
        }
      } else if (/^(?:pier|mpa|group):[a-z0-9-]+$/.test(rawU)) {
        placeUnitIds.push(rawU);
        unitIds.push(rawU);
      } else if (/^pier:/.test(rawU)) {
        var pierSlug = rawU.slice(5).replace(/\bfishing\b/g, " ").replace(/\bpier\b/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        if (pierSlug) {
          placeUnitIds.push("pier:" + pierSlug);
          unitIds.push("pier:" + pierSlug);
        }
      }
    }

    var rawWsr = asList(src.wsr_numbers).concat(asList(src.wsr), src === input ? [] : asList(input.wsr));
    for (var wsi = 0; wsi < rawWsr.length; wsi++) {
      var wm = String(rawWsr[wsi] || "").match(/(\d{2}-\d{2}-\d{3})/);
      if (wm) wsrNumbers.push(wm[1]);
    }
    if (typeof input.title === "string" || typeof input.description === "string") {
      var wsrText = (input.title || "") + " " + (input.description || "");
      WSR_RE.lastIndex = 0;
      var wMatch;
      while ((wMatch = WSR_RE.exec(wsrText)) !== null) {
        wsrNumbers.push(wMatch[1]);
      }
    }

    // If explicit reach_ids exist for a water, strip bare parent water:<id> from unit_ids
    // so reach-scoped notices/targets never blur into sibling reaches or generic river.
    var reachParents = Object.create(null);
    for (var rp = 0; rp < reachIds.length; rp++) {
      reachParents[reachIds[rp].split("/")[0]] = 1;
    }
    // If explicit sub_area_ids exist for a marine area, strip bare parent ma:<code>
    // so sub-area notices/targets never blur into sibling sub-areas or whole MA.
    var subParents = Object.create(null);
    for (var sp = 0; sp < subAreaIds.length; sp++) {
      subParents[subAreaIds[sp].split("/")[0]] = 1;
    }
    var filteredUnitIds = [];
    for (var fu = 0; fu < unitIds.length; fu++) {
      if (!reachParents[unitIds[fu]] && !subParents[unitIds[fu]]) filteredUnitIds.push(unitIds[fu]);
    }
    var filteredMaCodes = [];
    for (var fm = 0; fm < maCodes.length; fm++) {
      if (!subParents["ma:" + maCodes[fm]]) filteredMaCodes.push(maCodes[fm]);
    }

    var outUnits = uniqueSorted(filteredUnitIds);
    var outWaters = uniqueSorted(waterIds);
    var outReaches = uniqueSorted(reachIds);
    var outSubAreas = uniqueSorted(subAreaIds);
    var outPartial = uniqueSorted(partialAreas);
    var outPlaces = uniqueSorted(placeUnitIds);
    var outMas = uniqueSorted(filteredMaCodes);
    var outWsrs = uniqueSorted(wsrNumbers);

    return {
      unit_ids: outUnits,
      water_ids: outWaters,
      reach_ids: outReaches,
      sub_area_ids: outSubAreas,
      partial_areas: outPartial,
      place_unit_ids: outPlaces,
      marine_area_codes: outMas,
      wsr_numbers: outWsrs,
      location_missing: !!(src.location_missing || input.location_missing),
      location_source: src.location_source || input.location_source || null,
      unresolved: unresolved,
      mapped: !unresolved && (outUnits.length > 0 || outReaches.length > 0 || outSubAreas.length > 0 || outPlaces.length > 0 || outMas.length > 0)
    };
  }

  function isNoticeMapped(notice) {
    if (!notice || typeof notice !== "object") return false;
    if (notice.unmapped === true || notice.unresolved === true) return false;
    if (notice.scope && typeof notice.scope === "object") {
      if (notice.scope.unmapped === true || notice.scope.unresolved === true ||
          notice.scope.location_missing === true ||
          notice.scope.scope_level === "unmapped" || notice.scope.scope_level === "unverified") {
        return false;
      }
      var ns = normalizeScope(notice);
      return ns.mapped;
    }
    if (notice.flags && typeof notice.flags === "object" && Array.isArray(notice.flags.units)) {
      return notice.flags.units.length > 0;
    }
    return false;
  }

  function isLegacyProseFeed(feed) {
    if (!feed || typeof feed !== "object" || typeof feed.generated_utc !== "string") return false;
    if (Number(feed.schema_version) >= 2) return false;
    if (!Array.isArray(feed.notices) || !feed.notices.length) return false;
    return feed.notices.some(function (n) {
      return n && n.scope && n.scope.location_source !== "explicit_field";
    });
  }

  function isFeedFresh(feed, nowMs) {
    var now = nowMs == null ? Date.now() : Number(nowMs);
    if (!feed || typeof feed !== "object") return false;
    if (feed.__fromCache === true) return false;
    if (feed.status !== "ok" || feed.coverage !== "advisory_only") return false;
    if (feed.feed_url !== FEED_URL) return false;
    if (!isFreshTimestamp(feed.fetched_ok_at, now)) return false;
    if (typeof feed.snapshot_hash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(feed.snapshot_hash)) return false;
    if (!Array.isArray(feed.notices) || feed.notices.length === 0) return false;
    for (var i = 0; i < feed.notices.length; i++) {
      var n = feed.notices[i];
      if (!n || typeof n !== "object" || !n.guid || !n.title || !n.link || !n.hash) return false;
    }
    return true;
  }

  function classifyNoticeDate(notice, targetDatePT) {
    if (!isValidDateString(targetDatePT)) return "unverified";
    if (!notice || notice.date_status === "unverified" || notice.date_unresolved === true) return "unverified";
    var start = notice.effective_start != null ? notice.effective_start : notice.effective_date;
    var end = notice.effective_end != null ? notice.effective_end : notice.expires_on;

    // Require BOTH endpoints for deterministic PT inclusive date evaluation;
    // partial, absent, malformed, or inverted date ranges fail closed as "unverified".
    if (!isValidDateString(start) || !isValidDateString(end) || end < start) {
      return "unverified";
    }

    // PT inclusive effective dates: expires *after* effective_end PT (active through end of effective_end PT).
    if (targetDatePT > end) return "expired";
    if (targetDatePT < start) return "scheduled";
    return "active";
  }

  function noticeMatchesTarget(notice, target) {
    var ns = normalizeScope(notice);
    var ts = normalizeScope(target);
    if (!ns.mapped || !ts.mapped) return false;

    // 1. Place-specific notices (e.g. pier:edmonds, mpa:sund-rock) match ONLY that exact place unit.
    if (ns.place_unit_ids.length > 0 && ns.marine_area_codes.length === 0 && ns.sub_area_ids.length === 0 && ns.water_ids.length === 0) {
      for (var np = 0; np < ns.place_unit_ids.length; np++) {
        if (ts.place_unit_ids.indexOf(ns.place_unit_ids[np]) >= 0) return true;
      }
      return false;
    }

    // 2. Marine sub-area notices (e.g. ma:8-2/tulalip-terminal) match ONLY that exact sub-area,
    //    NEVER the entire parent marine area (ma:8-2).
    if (ns.sub_area_ids.length > 0 && ns.marine_area_codes.length === 0) {
      for (var nsa = 0; nsa < ns.sub_area_ids.length; nsa++) {
        if (ts.sub_area_ids.indexOf(ns.sub_area_ids[nsa]) >= 0) return true;
      }
      return false;
    }

    // 3. Target with explicit reach_ids (e.g. water:green-river/kent-s-212th):
    //    matches exact reach_id OR whole-water parent (water:<id> in ns.unit_ids with no sub-reaches).
    if (ts.reach_ids.length > 0) {
      for (var tr = 0; tr < ts.reach_ids.length; tr++) {
        var tReach = ts.reach_ids[tr];
        if (ns.reach_ids.indexOf(tReach) >= 0) return true;
        var parentUnit = tReach.split("/")[0];
        if (ns.unit_ids.indexOf(parentUnit) >= 0) return true;
      }
      return false;
    }

    // 4. Generic river/water target (water_ids without reach_ids):
    //    matches ONLY whole-water notices (water:<id> in ns.unit_ids).
    //    A reach-specific notice (e.g. Kent S 212th) MUST NOT match generic river here
    //    (evaluate() separately flags generic river as "unverified" when child reach notices exist).
    if (ts.water_ids.length > 0) {
      for (var tw = 0; tw < ts.water_ids.length; tw++) {
        if (ns.unit_ids.indexOf("water:" + ts.water_ids[tw]) >= 0) return true;
      }
      return false;
    }

    // 5. Target with marine sub_area_ids (e.g. ma:8-2/tulalip-terminal, ma:4/east-of-bonilla-tatoosh):
    //    matches exact sub_area_id OR whole parent marine_area_code (ma:4).
    if (ts.sub_area_ids.length > 0) {
      for (var tsa = 0; tsa < ts.sub_area_ids.length; tsa++) {
        if (ns.sub_area_ids.indexOf(ts.sub_area_ids[tsa]) >= 0) return true;
        var parentMa = ts.sub_area_ids[tsa].slice(3).split("/")[0];
        if (ns.marine_area_codes.indexOf(parentMa) >= 0) return true;
      }
      return false;
    }

    // 6. Place unit target (e.g. pier:edmonds) optionally carrying marineArea (e.g. 9):
    //    matches exact pier:edmonds notice OR whole marine_area_code notice (ma:9).
    if (ts.place_unit_ids.length > 0) {
      for (var tp = 0; tp < ts.place_unit_ids.length; tp++) {
        if (ns.place_unit_ids.indexOf(ts.place_unit_ids[tp]) >= 0) return true;
      }
    }

    // 7. Strict marine_area_code matching: MA 8 != 8-1 != 8-2 (exact match only).
    if (ts.marine_area_codes.length > 0) {
      for (var tm = 0; tm < ts.marine_area_codes.length; tm++) {
        if (ns.marine_area_codes.indexOf(ts.marine_area_codes[tm]) >= 0) return true;
      }
      return false;
    }

    return false;
  }

  function hasAmbiguousParentScope(notice, targetScope) {
    var ns = normalizeScope(notice);
    // Generic river target (no reach_id) when feed has a reach-specific notice on that same water -> unverified!
    if (targetScope.water_ids.length > 0 && targetScope.reach_ids.length === 0 && ns.reach_ids.length > 0) {
      for (var i = 0; i < ns.reach_ids.length; i++) {
        var parentWater = ns.reach_ids[i].slice(6).split("/")[0];
        if (targetScope.water_ids.indexOf(parentWater) >= 0) return true;
      }
    }
    // Generic marine area target (unknown side of partial boundary, e.g. ma:4 or ma:12)
    // when notice targets a sub-area of that MA or marks that MA in partial_areas -> unresolved!
    if (targetScope.marine_area_codes.length > 0 && targetScope.sub_area_ids.length === 0) {
      for (var si = 0; si < ns.sub_area_ids.length; si++) {
        var parentMa = ns.sub_area_ids[si].slice(3).split("/")[0];
        if (targetScope.marine_area_codes.indexOf(parentMa) >= 0) return true;
      }
      for (var pi = 0; pi < ns.partial_areas.length; pi++) {
        var pCode = ns.partial_areas[pi].slice(3);
        if (targetScope.marine_area_codes.indexOf(pCode) >= 0) return true;
      }
    }
    // Specific marine sub-area target when feed has an unmapped partial boundary in the same MA
    if (targetScope.sub_area_ids.length > 0 && ns.partial_areas.length > 0) {
      for (var tsi = 0; tsi < targetScope.sub_area_ids.length; tsi++) {
        var tParent = targetScope.sub_area_ids[tsi].split("/")[0];
        if (ns.partial_areas.indexOf(tParent) >= 0) return true;
      }
    }
    return false;
  }

  function ruleMatchesSpecies(ruleSpecies, filterSpecies) {
    if (!filterSpecies) return true;
    var r = String(ruleSpecies || "").toLowerCase();
    var f = String(filterSpecies || "").toLowerCase();
    if (!r || r === f) return true;
    if (f === "crab" && /crab|dungeness/.test(r)) return true;
    if (f === "dungeness" && (r === "dungeness" || r === "crab")) return true;
    if (f === "salmon" && /chinook|coho|chum|sockeye|pink|salmon/.test(r)) return true;
    return false;
  }

  function collectExplicitClosures(targetScope, targetDatePT, opts, target) {
    var out = [];
    if (!isValidDateString(targetDatePT) || !targetScope || !targetScope.mapped) return out;
    var wd = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(targetDatePT + "T12:00:00Z").getUTCDay()];
    var wantSpecies = (opts && opts.species) || (target && target.species) || null;
    var rawList = [];
    if (opts && Array.isArray(opts.explicitClosures)) rawList = rawList.concat(opts.explicitClosures);
    if (opts && Array.isArray(opts.baselineRules)) rawList = rawList.concat(opts.baselineRules);
    for (var i = 0; i < rawList.length; i++) {
      var r = rawList[i];
      if (!r || (r.status !== "closed" && r.status !== "restricted")) continue;
      if (r.start && targetDatePT < r.start) continue;
      if (r.end && targetDatePT > r.end) continue;
      if (Array.isArray(r.weekdays) && r.weekdays.length && r.weekdays.indexOf(wd) < 0) continue;
      if (!ruleMatchesSpecies(r.species, wantSpecies)) continue;
      var ru = String(r.unit || "").trim().toLowerCase();
      if (!ru) continue;
      var hit = false;
      if (targetScope.sub_area_ids.length > 0) {
        if (targetScope.sub_area_ids.indexOf(ru) >= 0) hit = true;
        else {
          for (var s = 0; s < targetScope.sub_area_ids.length; s++) {
            if (targetScope.sub_area_ids[s].split("/")[0] === ru) { hit = true; break; }
          }
        }
      } else if (targetScope.reach_ids.length > 0) {
        if (targetScope.reach_ids.indexOf(ru) >= 0) hit = true;
        else {
          for (var k = 0; k < targetScope.reach_ids.length; k++) {
            if (targetScope.reach_ids[k].split("/")[0] === ru) { hit = true; break; }
          }
        }
      } else if (targetScope.unit_ids.indexOf(ru) >= 0) {
        hit = true;
      }
      if (!hit) continue;
      out.push({
        id: r.id || null,
        unit: ru,
        species: r.species || null,
        status: r.status,
        start: r.start || null,
        end: r.end || null,
        checked_on: r.checked_on || null,
        source_url: safeWdfwUrl(r.source_url),
        rule_text: r.rule_text || ""
      });
    }
    return out;
  }

  function noticeOrderId(notice) {
    if (!notice || typeof notice !== "object") return null;
    if (typeof notice.order_id === "string" && /^\d{2}-\d{2,4}$/.test(notice.order_id.trim())) {
      return notice.order_id.trim().toLowerCase();
    }
    var m = /^(\d{2}-\d{2,4})(?=-|$)/.exec(String(notice.guid || "").trim());
    return m ? m[1].toLowerCase() : null;
  }

  function validateWsrRecords(wsrRecords) {
    var valid = [];
    var conflict = false;
    if (!Array.isArray(wsrRecords) || !wsrRecords.length) return { records: valid, conflict: false };
    var seenRepeals = Object.create(null);
    for (var i = 0; i < wsrRecords.length; i++) {
      var rec = wsrRecords[i];
      if (!rec || typeof rec !== "object") { conflict = true; continue; }
      var wsrNum = typeof rec.wsr_number === "string" && /^\d{2}-\d{2}-\d{3}$/.test(rec.wsr_number.trim()) ? rec.wsr_number.trim() : null;
      var ordId = typeof rec.order_id === "string" && /^\d{2}-\d{2,4}$/.test(rec.order_id.trim()) ? rec.order_id.trim().toLowerCase() : null;
      var effDate = isValidDateString(rec.effective_date) ? rec.effective_date : null;
      var safeSrc = safeWdfwUrl(rec.source_url);
      if (!wsrNum || !ordId || !effDate || safeSrc === SOURCE_URL) {
        conflict = true;
        continue;
      }
      var reps = Array.isArray(rec.repealers) ? rec.repealers : [];
      var cleanReps = [];
      for (var ri = 0; ri < reps.length; ri++) {
        var rep = reps[ri];
        if (!rep || typeof rep !== "object") { conflict = true; continue; }
        var rOrd = typeof rep.order_id === "string" && /^\d{2}-\d{2,4}$/.test(rep.order_id.trim()) ? rep.order_id.trim().toLowerCase() : null;
        var rWac = typeof rep.wac === "string" && /^wac\s+\d{3}-\d{3}-\d{5}[a-z0-9]*$/i.test(rep.wac.trim()) ? rep.wac.trim().toLowerCase() : null;
        var rEff = isValidDateString(rep.effective_date) ? rep.effective_date : null;
        if ((!rOrd && !rWac) || !rEff) { conflict = true; continue; }
        if (rOrd) {
          if (seenRepeals["ord:" + rOrd] && seenRepeals["ord:" + rOrd] !== rEff) conflict = true;
          seenRepeals["ord:" + rOrd] = rEff;
        }
        if (rWac) {
          if (seenRepeals["wac:" + rWac] && seenRepeals["wac:" + rWac] !== rEff) conflict = true;
          seenRepeals["wac:" + rWac] = rEff;
        }
        cleanReps.push({ order_id: rOrd, wac: rWac, effective_date: rEff });
      }
      valid.push({
        wsr_number: wsrNum,
        order_id: ordId,
        effective_date: effDate,
        adopts_wac: typeof rec.adopts_wac === "string" ? rec.adopts_wac.trim() : null,
        source_url: safeSrc,
        repealers: cleanReps,
        clauses: Array.isArray(rec.clauses) ? rec.clauses : []
      });
    }
    return { records: valid, conflict: conflict };
  }

  function buildSupersededSet(notices, targetDatePT, wsrRecords) {
    var set = Object.create(null);
    if (!isValidDateString(targetDatePT)) return set;
    if (Array.isArray(notices)) {
      for (var i = 0; i < notices.length; i++) {
        var n = notices[i];
        if (!n || typeof n !== "object") continue;
        var refs = asList(n.supersedes).concat(asList(n.repeals));
        if (!refs.length) continue;
        var dClass = classifyNoticeDate(n, targetDatePT);
        if (dClass !== "active" && dClass !== "expired") continue;
        for (var j = 0; j < refs.length; j++) {
          var id = String(refs[j] || "").trim().toLowerCase();
          if (id) set[id] = 1;
        }
      }
    }
    if (Array.isArray(wsrRecords)) {
      for (var wi = 0; wi < wsrRecords.length; wi++) {
        var rec = wsrRecords[wi];
        if (!rec || !Array.isArray(rec.repealers)) continue;
        for (var rj = 0; rj < rec.repealers.length; rj++) {
          var rep = rec.repealers[rj];
          if (!rep || !isValidDateString(rep.effective_date) || targetDatePT < rep.effective_date) continue;
          if (rep.order_id) set[rep.order_id] = 1;
          if (rep.wac) set[rep.wac] = 1;
        }
      }
    }
    return set;
  }

  function isNoticeSuperseded(notice, supersededSet) {
    if (!notice || !supersededSet) return false;
    var guid = String(notice.guid || "").trim().toLowerCase();
    if (guid && supersededSet[guid]) return true;
    var ord = noticeOrderId(notice);
    if (ord && supersededSet[ord]) return true;
    if (typeof notice.wac === "string" && supersededSet[notice.wac.trim().toLowerCase()]) return true;
    var wsrs = notice.scope && Array.isArray(notice.scope.wsr_numbers) ? notice.scope.wsr_numbers : [];
    for (var i = 0; i < wsrs.length; i++) {
      if (supersededSet[String(wsrs[i]).toLowerCase()]) return true;
    }
    return false;
  }

  function suppressesOpenText(text) {
    return /\b(?:open|clear|no\s+restrictions?)\b/i.test(String(text || ""));
  }

  function unverifiedResult(reason, targetDatePT, feed, explicitClosures) {
    return {
      status: "unverified",
      verified: false,
      suppressOpen: true,
      reason: reason,
      label: UNVERIFIED_COPY,
      badge: "Unverified",
      targetDatePT: targetDatePT,
      fetched_ok_at: feed && typeof feed.fetched_ok_at === "string" ? feed.fetched_ok_at : null,
      snapshot_hash: feed && typeof feed.snapshot_hash === "string" ? feed.snapshot_hash : null,
      source_url: SOURCE_URL,
      active: [],
      scheduled: [],
      unresolved: [],
      explicitClosures: explicitClosures || [],
      ambiguousBoundary: false,
      supersededCount: 0,
      unmappedCount: 0,
      coverageWarning: "",
      expiredCount: 0
    };
  }

  function evaluate(target, feed, opts) {
    // True wall-clock now is used for <24h feed freshness; selected Pacific trip day applies to rule date ONLY.
    var freshnessNowMs = opts && opts.freshnessNow != null
      ? Number(opts.freshnessNow)
      : (opts && opts.now != null ? Number(opts.now) : Date.now());
    var dateInfo = resolveTripDate(target, opts);
    if (!dateInfo.ok) {
      return unverifiedResult(dateInfo.reason || "invalid_date", null, feed, []);
    }
    var targetDatePT = dateInfo.date;

    var targetScope = normalizeScope(target);
    var explicitClosures = collectExplicitClosures(targetScope, targetDatePT, opts, target);
    if (!targetScope.mapped) {
      return unverifiedResult("unmapped_target", targetDatePT, feed, explicitClosures);
    }

    if (!feed || typeof feed !== "object") {
      return unverifiedResult("missing_feed", targetDatePT, null, explicitClosures);
    }
    if (feed.status === "unmapped" || feed.mapped === false) {
      return unverifiedResult("unmapped_feed", targetDatePT, feed, explicitClosures);
    }
    if (!isFeedFresh(feed, freshnessNowMs)) {
      var reason = feed.status === "stale" || (feed.fetched_ok_at && !isFreshTimestamp(feed.fetched_ok_at, freshnessNowMs))
        ? "stale_feed"
        : "invalid_feed";
      return unverifiedResult(reason, targetDatePT, feed, explicitClosures);
    }

    // Pre-R2 prose-scraped snapshots lack explicit Location:/Locations: provenance -> fail closed!
    if (isLegacyProseFeed(feed)) {
      var legacyRes = unverifiedResult("legacy_prose_scope", targetDatePT, feed, explicitClosures);
      legacyRes.unmappedCount = feed.notices.length;
      legacyRes.coverageWarning = COVERAGE_COPY;
      return legacyRes;
    }

    var rawWsr = (opts && Object.prototype.hasOwnProperty.call(opts, "wsrRecords"))
      ? opts.wsrRecords
      : (Array.isArray(feed.wsr_records) ? feed.wsr_records : []);
    var wsrCheck = validateWsrRecords(rawWsr);
    var wsrRecords = wsrCheck.conflict ? [] : wsrCheck.records;
    var supersededSet = buildSupersededSet(feed.notices, targetDatePT, wsrRecords);
    var active = [];
    var scheduled = [];
    var unresolved = [], unmappedCount = 0, ambiguousCount = 0;
    var expiredCount = 0, supersededCount = 0;
    var ambiguousBoundary = false;
    var isPierWithoutMa = targetScope.place_unit_ids.some(function (u) { return u.indexOf("pier:") === 0; }) &&
      targetScope.marine_area_codes.length === 0 &&
      targetScope.sub_area_ids.length === 0 &&
      targetScope.water_ids.length === 0;
    var unmappedParentPier = false;

    for (var i = 0; i < feed.notices.length; i++) {
      var notice = feed.notices[i];
      if (isNoticeSuperseded(notice, supersededSet)) {
        supersededCount++;
        continue;
      }
      if (!isNoticeMapped(notice)) {
        if (hasAmbiguousParentScope(notice, targetScope)) {
          var unmAmbClass = classifyNoticeDate(notice, targetDatePT);
          if (unmAmbClass !== "expired") {
            ambiguousCount++;
            ambiguousBoundary = true;
          }
        }
        unmappedCount++;
        continue;
      }
      if (hasAmbiguousParentScope(notice, targetScope)) {
        var ambClass = classifyNoticeDate(notice, targetDatePT);
        if (ambClass !== "expired") {
          ambiguousCount++;
          ambiguousBoundary = true;
          continue;
        }
        expiredCount++;
        continue;
      }
      if (!noticeMatchesTarget(notice, targetScope)) {
        if (isPierWithoutMa) {
          var pierNs = normalizeScope(notice);
          if ((pierNs.marine_area_codes.length > 0 || pierNs.sub_area_ids.length > 0 || pierNs.partial_areas.length > 0) &&
              classifyNoticeDate(notice, targetDatePT) !== "expired") {
            unmappedParentPier = true;
          }
        }
        continue;
      }

      var dateClass = classifyNoticeDate(notice, targetDatePT);
      if (dateClass === "expired") {
        expiredCount++;
        continue;
      }

      var entry = {
        guid: notice.guid,
        order_id: noticeOrderId(notice),
        title: notice.title,
        link: safeWdfwUrl(notice.link),
        pub_date: notice.pub_date || null,
        effective_start: notice.effective_start || notice.effective_date || null,
        effective_end: notice.effective_end || notice.expires_on || null,
        action: notice.action || "unknown",
        species: notice.flags && Array.isArray(notice.flags.species) ? notice.flags.species.slice() : [],
        scope: normalizeScope(notice),
        status: dateClass,
        badge: dateClass === "scheduled" ? SCHEDULED_COPY : "Emergency rule"
      };
      if (dateClass === "unverified" || notice.species_unresolved === true) {
        entry.status = "unverified";
        entry.badge = notice.species_unresolved === true ? "Species unverified" : "Dates unverified";
        unresolved.push(entry);
      } else if (dateClass === "scheduled") scheduled.push(entry);
      else active.push(entry);
    }

    // Separately evaluate successor clauses from saved, cited WSR orders (without mutating RSS Locations).
    var activeOrderIds = Object.create(null);
    for (var ao = 0; ao < active.length; ao++) {
      if (active[ao].order_id) activeOrderIds[active[ao].order_id] = 1;
    }
    var wantSpecies = (opts && opts.species) || (target && target.species) || null;
    for (var wi = 0; wi < wsrRecords.length; wi++) {
      var rec = wsrRecords[wi];
      if (targetDatePT < rec.effective_date) continue;
      for (var ci = 0; ci < rec.clauses.length; ci++) {
        var cl = rec.clauses[ci];
        if (!cl || typeof cl !== "object") continue;
        if (hasAmbiguousParentScope(cl, targetScope)) {
          var clAmbClass = classifyNoticeDate(cl, targetDatePT);
          if (clAmbClass !== "expired") {
            ambiguousCount++;
            ambiguousBoundary = true;
          } else {
            expiredCount++;
          }
          continue;
        }
        if (!noticeMatchesTarget(cl, targetScope)) {
          if (isPierWithoutMa) {
            var clNs = normalizeScope(cl);
            if ((clNs.marine_area_codes.length > 0 || clNs.sub_area_ids.length > 0 || clNs.partial_areas.length > 0) &&
                classifyNoticeDate(cl, targetDatePT) !== "expired") {
              unmappedParentPier = true;
            }
          }
          continue;
        }
        var clClass = classifyNoticeDate(cl, targetDatePT);
        if (clClass === "expired") {
          expiredCount++;
          continue;
        }
        if (clClass === "scheduled") continue;
        if (clClass === "unverified") {
          unresolved.push({
            guid: cl.id || ("wsr-" + rec.wsr_number),
            order_id: rec.order_id,
            wsr_number: rec.wsr_number,
            wac: rec.adopts_wac,
            source: "wsr_clause",
            title: cl.title || ("WSR " + rec.wsr_number),
            link: rec.source_url,
            effective_start: cl.effective_start || null,
            effective_end: cl.effective_end || null,
            action: cl.action || "unknown",
            species: Array.isArray(cl.species) ? cl.species.slice() : [],
            scope: normalizeScope(cl),
            status: "unverified",
            badge: "Dates unverified"
          });
          continue;
        }
        var clSpecies = Array.isArray(cl.species) ? cl.species : [];
        if (wantSpecies && clSpecies.length && !clSpecies.some(function (sp) { return ruleMatchesSpecies(sp, wantSpecies); })) {
          continue;
        }
        if (cl.action === "closure") {
          var clId = cl.id || ("wsr-" + rec.wsr_number + "-closure");
          if (!explicitClosures.some(function (c) { return c.id === clId; })) {
            explicitClosures.push({
              id: clId,
              unit: targetScope.sub_area_ids[0] || targetScope.unit_ids[0] || "",
              species: clSpecies[0] || null,
              status: "closed",
              start: cl.effective_start || null,
              end: cl.effective_end || null,
              checked_on: rec.effective_date,
              source_url: rec.source_url,
              rule_text: cl.rule_text || cl.title || ("Closed under WSR " + rec.wsr_number)
            });
          }
        } else if (!activeOrderIds[rec.order_id]) {
          active.push({
            guid: cl.id || ("wsr-" + rec.wsr_number),
            order_id: rec.order_id,
            wsr_number: rec.wsr_number,
            wac: rec.adopts_wac,
            source: "wsr_clause",
            title: cl.title || ("WSR " + rec.wsr_number + " (Order " + rec.order_id + ")"),
            link: rec.source_url,
            pub_date: null,
            effective_start: cl.effective_start || null,
            effective_end: cl.effective_end || null,
            action: cl.action || "unknown",
            species: clSpecies.slice(),
            scope: normalizeScope(cl),
            status: "active",
            badge: "Emergency rule"
          });
        }
      }
    }

    // A confirmed date range and complete coverage are separate questions.
    // An unresolved row or conflicting WSR repeal blocks permissions without erasing other notices.
    var gap = wsrCheck.conflict ? "conflicting_repeal" : unresolved.length ? "invalid_notice_date" : ambiguousCount ? "ambiguous_reach" : unmappedCount ? "unmapped_feed" : unmappedParentPier ? "unmapped_pier_area" : null;
    var first = active[0] || scheduled[0];
    return {
      status: active.length ? "active_rule" : scheduled.length ? "scheduled_change" : gap ? "unverified" : "clear",
      verified: !gap && explicitClosures.length === 0,
      suppressOpen: !!gap || active.length > 0 || explicitClosures.length > 0,
      reason: active.length ? "active_emergency_rule" : scheduled.length ? "scheduled_rule_change" : gap,
      label: active.length ? ACTIVE_COPY : scheduled.length ? SCHEDULED_COPY : gap ? UNVERIFIED_COPY : "",
      badge: first ? first.badge : gap ? "Unverified" : null,
      targetDatePT: targetDatePT,
      fetched_ok_at: feed.fetched_ok_at,
      snapshot_hash: feed.snapshot_hash,
      source_url: first ? first.link : SOURCE_URL,
      active: active,
      scheduled: scheduled,
      unresolved: unresolved,
      explicitClosures: explicitClosures,
      ambiguousBoundary: ambiguousBoundary,
      repealConflict: wsrCheck.conflict,
      supersededCount: supersededCount,
      unmappedCount: unmappedCount,
      coverageWarning: gap ? COVERAGE_COPY : "",
      expiredCount: expiredCount
    };
  }

  function canShowOpen(target, feed, opts) {
    var res = evaluate(target, feed, opts);
    return res.verified === true && res.suppressOpen === false;
  }

  function summarizeForFinder(target, feed, opts) {
    var res = evaluate(target, feed, opts);
    return {
      allowOpen: res.verified === true && res.suppressOpen === false,
      status: res.status,
      reason: res.reason,
      badge: res.badge,
      message: res.label,
      sourceUrl: res.source_url,
      active: res.active,
      scheduled: res.scheduled,
      unresolved: res.unresolved,
      explicitClosures: res.explicitClosures,
      ambiguousBoundary: res.ambiguousBoundary,
      supersededCount: res.supersededCount,
      unmappedCount: res.unmappedCount,
      coverageWarning: res.coverageWarning,
      targetDatePT: res.targetDatePT,
      fetched_ok_at: res.fetched_ok_at,
      snapshot_hash: res.snapshot_hash
    };
  }

  function targetFromReconSpec(spec) {
    if (!spec || typeof spec !== "object") return {};
    var out = {};
    if (spec.unit_id || spec.unitId || spec.unit) out.unit_id = spec.unit_id || spec.unitId || spec.unit;
    if (spec.sub_area_id || spec.subArea) out.sub_area_id = spec.sub_area_id || spec.subArea;
    if (spec.water_id || spec.waterId) out.water_id = spec.water_id || spec.waterId;
    if (spec.reach_id || spec.reachId) out.reach_id = spec.reach_id || spec.reachId;
    if (spec.marine_area_code || spec.marineArea || spec.marine_area) {
      out.marine_area_code = spec.marine_area_code || spec.marineArea || spec.marine_area;
    }
    if (spec.species && typeof spec.species === "string") out.species = spec.species;
    // Preserve exact pier:*, mpa:*, water:*, ma:* identity from spec.id even when marineArea is also present.
    if (!out.unit_id && typeof spec.id === "string") {
      if (/^(?:pier|mpa|water|ma):/i.test(spec.id)) {
        out.unit_id = spec.id;
      } else if (!out.water_id && !out.reach_id && (spec.kind === "river" || spec.kind === "lake" || spec.kind === "reservoir")) {
        out.water_id = spec.id;
      }
    }
    return out;
  }

  function evaluateForSpec(spec, feed, opts) {
    var resolvedFeed = feed !== undefined ? feed : (cachedFeed || root.SalishEmergencyFeed || null);
    var evalOpts = opts ? Object.assign({}, opts) : {};
    // Capture clock (freshnessNow) stays strictly separate from selected Pacific trip day.
    if (evalOpts.freshnessNow == null && evalOpts.now == null) {
      evalOpts.freshnessNow = Date.now();
    }
    if (spec && Array.isArray(spec.baselineRules) && !evalOpts.baselineRules) {
      evalOpts.baselineRules = spec.baselineRules;
    }
    if (spec && Array.isArray(spec.wsrRecords) && !Object.prototype.hasOwnProperty.call(evalOpts, "wsrRecords")) {
      evalOpts.wsrRecords = spec.wsrRecords;
    }
    evalOpts.useContext = true;
    var dateInfo = resolveTripDate(spec, evalOpts);
    evalOpts.targetDate = dateInfo.ok ? dateInfo.date : (dateInfo.reason === "missing_date" ? "" : "__invalid__");
    var res = evaluate(targetFromReconSpec(spec), resolvedFeed, evalOpts);
    if (spec && (isInlandKind(spec.kind) || isInlandKind(spec.waterType) || isInlandKind(spec.water_type) || spec.is_marine === false)) {
      res.inland = true;
    }
    return res;
  }

  function renderBannerHTML(result) {
    if (!result || (result.status === "clear" && !(result.explicitClosures && result.explicitClosures.length))) return "";
    if (result.status === "unavailable") {
      return '<div class="rb-banner closed" data-rb-emergency="unavailable" role="alert"><b>Emergency rules</b>' +
        '<a class="rb-link" href="' + esc(safeWdfwUrl(result.source_url)) +
        '" target="_blank" rel="noopener noreferrer">' + esc(UNAVAILABLE_COPY) + "</a></div>";
    }
    var html = "";
    function append(rows, kind, heading) {
      (rows || []).forEach(function (entry) {
        var range = kind === "unresolved" ? "" : " (" + entry.effective_start + " through " + entry.effective_end + " PT)";
        var unresKind = kind === "unresolved" && entry.badge === "Species unverified" ? "WDFW notice · species unverified" : heading;
        html += '<div class="rb-banner' + (kind === "active" ? " closed" : "") + '" data-rb-emergency="' + kind +
          '" role="status"><b>' + esc(unresKind) + "</b>" + esc(entry.title + range) +
          ' <a class="rb-link" href="' + esc(safeWdfwUrl(entry.link)) +
          '" target="_blank" rel="noopener noreferrer">WDFW notice \u2197</a></div>';
      });
    }
    (result.explicitClosures || []).forEach(function (c) {
      var span = c.start && c.end ? " (" + c.start + " through " + c.end + " PT)" : "";
      html += '<div class="rb-banner closed" data-rb-emergency="closure" role="status"><b>Closure/restriction</b>' +
        esc((c.species ? c.species + " · " : "") + (c.rule_text || c.status) + span) +
        ' <a class="rb-link" href="' + esc(safeWdfwUrl(c.source_url)) +
        '" target="_blank" rel="noopener noreferrer">WDFW source \u2197</a></div>';
    });
    append(result.active, "active", "Emergency rule active");
    append(result.scheduled, "scheduled", SCHEDULED_COPY);
    append(result.unresolved, "unresolved", "WDFW notice · dates unverified");
    if (result.status === "unverified" || result.coverageWarning) {
      var dateUnverified = isDateUnverifiedReason(result.reason);
      var warningText = dateUnverified ? DATE_UNVERIFIED_COPY : (result.coverageWarning || "");
      html += '<div class="rb-banner" data-rb-emergency="unverified" role="status"><b>Emergency rules</b>' +
        (warningText ? esc(warningText) + " " : "") +
        '<a class="rb-link" href="' + SOURCE_URL +
        '" target="_blank" rel="noopener noreferrer">' + esc(UNVERIFIED_COPY) + "</a></div>";
    }
    return html;
  }

  function isInlandTarget(res, specOrOpts) {
    if (res && (res.inland === true || isInlandKind(res.kind) || isInlandKind(res.targetKind))) return true;
    if (typeof specOrOpts === "string") return isInlandKind(specOrOpts);
    if (specOrOpts && typeof specOrOpts === "object") {
      if (specOrOpts.inland === true || specOrOpts.is_marine === false) return true;
      if (isInlandKind(specOrOpts.kind) || isInlandKind(specOrOpts.waterType) || isInlandKind(specOrOpts.water_type)) return true;
    }
    return false;
  }

  function reconSummary(result, offline, specOrOpts) {
    var res = result || {}, active = res.active || [], scheduled = res.scheduled || [];
    var dateUnverified = isDateUnverifiedReason(res.reason);
    var chip = offline ? "Offline" : active.length ? "Active" : scheduled.length ? "Scheduled" : "Check";
    var notes = [];
    if (dateUnverified) notes.push(DATE_UNVERIFIED_COPY);
    if (active.length) notes.push("WDFW · " + active[0].title);
    if (scheduled.length) notes.push("Scheduled · " + scheduled[0].title);
    if (!active.length && !scheduled.length && res.unresolved && res.unresolved.length)
      notes.push("Dates unverified · " + res.unresolved[0].title);
    if (res.coverageWarning && res.coverageWarning !== DATE_UNVERIFIED_COPY) notes.push(res.coverageWarning);
    if (res.status === "unavailable") notes.push("WDFW notices unavailable.");
    var inland = isInlandTarget(res, specOrOpts);
    notes.push(offline ? "Offline — check NWS directly" : (inland ? "Check local NWS forecast" : "Check NWS marine forecast"));
    return {
      chip: chip, alert: notes.join(" · "),
      date: dateUnverified
        ? "Trip date unverified"
        : (res.targetDatePT && (active.length || scheduled.length || res.verified) ? "For " + res.targetDatePT + " PT" : "Check before going")
    };
  }

  function invalidateInflight() {
    feedGen++;
    if (inflightAbort) {
      try { inflightAbort.abort(); } catch (e) { /* ignore */ }
      inflightAbort = null;
    }
    inflightFeed = null;
    inflightIsReconnect = false;
  }

  function setFeed(feed) {
    invalidateInflight();
    cachedFeed = feed || null;
    cachedFeedAt = cachedFeed ? Date.now() : 0;
    feedInvalidated = false;
    reconnectFailed = false;
    refreshActiveCards(false);
    return cachedFeed;
  }

  function getFeed() {
    return cachedFeed;
  }

  function readHeader(headers, name) {
    if (!headers) return null;
    var lower = name.toLowerCase();
    if (typeof headers.get === "function") {
      var direct = headers.get(lower);
      if (direct != null) return direct;
      if (name !== lower) {
        direct = headers.get(name);
        if (direct != null) return direct;
      }
    }
    if (typeof headers.forEach === "function") {
      var found = null;
      headers.forEach(function (val, key) {
        if (found == null && String(key).toLowerCase() === lower) found = val;
      });
      if (found != null) return found;
    }
    return null;
  }

  function hasCacheHeader(headers) {
    if (!headers) return false;
    if (typeof headers.get === "function") {
      if (headers.get("x-st-from-cache") || headers.get("X-St-From-Cache") ||
          headers.get("x-salish-cached") || headers.get("X-Salish-Cached")) return true;
    }
    if (typeof headers.has === "function") {
      if (headers.has("x-st-from-cache") || headers.has("X-St-From-Cache") ||
          headers.has("x-salish-cached") || headers.has("X-Salish-Cached")) return true;
    }
    if (readHeader(headers, "x-st-from-cache") || readHeader(headers, "x-salish-cached")) return true;
    var ageVal = readHeader(headers, "age");
    if (ageVal != null && String(ageVal).trim() !== "") {
      var ageParts = String(ageVal).split(",");
      for (var ai = 0; ai < ageParts.length; ai++) {
        var agePart = ageParts[ai].trim();
        if (!agePart) continue;
        var ageNum = Number(agePart);
        if (Number.isFinite(ageNum) && ageNum > 0) return true;
      }
    }
    var cfStatus = readHeader(headers, "cf-cache-status");
    if (cfStatus != null && String(cfStatus).trim() !== "") {
      var cfParts = String(cfStatus).split(",");
      for (var ci = 0; ci < cfParts.length; ci++) {
        var cfNorm = cfParts[ci].trim().toLowerCase();
        if (cfNorm === "stale" || cfNorm === "updating" || cfNorm === "hit") return true;
      }
    }
    return false;
  }

  function fetchLiveJson(fn, url, signal) {
    var init = signal ? { cache: "no-store", signal: signal } : { cache: "no-store" };
    return Promise.resolve().then(function () {
      return fn(url, init);
    }).then(function (r) {
      if (!r || r.status !== 200 || r.redirected || hasCacheHeader(r.headers)) {
        return null;
      }
      return Promise.resolve(r.json()).then(function (data) {
        if (!data || typeof data !== "object" || data.__fromCache === true) return null;
        return data;
      });
    }).catch(function () {
      return null;
    });
  }

  function raceWithTimeout(promise, ms, controller) {
    var setT = typeof setTimeout === "function" ? setTimeout : (root && typeof root.setTimeout === "function" ? root.setTimeout : null);
    var clrT = typeof clearTimeout === "function" ? clearTimeout : (root && typeof root.clearTimeout === "function" ? root.clearTimeout : null);
    if (typeof setT !== "function" || !(ms > 0)) {
      return Promise.resolve(promise).then(
        function (data) { return { timedOut: false, aborted: false, data: data }; },
        function () { return { timedOut: false, aborted: false, data: null }; }
      );
    }
    var timer = null;
    var settled = false;
    function cleanup() {
      if (timer != null && typeof clrT === "function") {
        clrT(timer);
        timer = null;
      }
    }
    return new Promise(function (resolve) {
      timer = setT(function () {
        if (settled) return;
        settled = true;
        timer = null;
        if (controller) {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }
        resolve({ timedOut: true, aborted: false, data: null });
      }, ms);
      if (timer && typeof timer.unref === "function") timer.unref();
      if (controller && controller.signal && typeof controller.signal.addEventListener === "function") {
        controller.signal.addEventListener("abort", function () {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ timedOut: false, aborted: true, data: null });
        });
      }
      Promise.resolve(promise).then(function (data) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ timedOut: false, aborted: false, data: data });
      }, function () {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ timedOut: false, aborted: false, data: null });
      });
    });
  }

  function loadFeed(fetchFn, opts) {
    var fn = fetchFn || (typeof fetch === "function" ? fetch : (root && typeof root.fetch === "function" ? root.fetch : null));
    if (!fn) return Promise.resolve(null);
    var force = !!(opts && opts.force);
    if (force) invalidateInflight();
    else if (inflightFeed) return inflightFeed;
    var fromReconnect = !!(opts && opts.fromReconnect);
    var bootOverride = (opts && opts.boot) || root.SalishBoot || null;
    var timeoutMs = (opts && typeof opts.timeoutMs === "number" && opts.timeoutMs > 0) ? opts.timeoutMs : FEED_TIMEOUT_MS;
    var myGen = ++feedGen;
    var AC = typeof AbortController === "function" ? AbortController : (root && typeof root.AbortController === "function" ? root.AbortController : null);
    var controller = AC ? new AC() : null;
    var signal = controller ? controller.signal : null;
    inflightAbort = controller;

    var fetchWork = Promise.resolve().then(function () {
      if (myGen !== feedGen) return null;
      if (bootOverride) return bootOverride;
      return fetchLiveJson(fn, "./data/boot.json", signal);
    }).then(function (boot) {
      if (myGen !== feedGen) return null;
      // Gate emergency_rules.json fetch on boot.available_feeds to avoid unrestricted 404 fetches.
      if (!boot || !Array.isArray(boot.available_feeds) || boot.available_feeds.indexOf("emergency_rules.json") < 0) {
        return null;
      }
      return fetchLiveJson(fn, "./data/emergency_rules.json", signal);
    });

    var p = raceWithTimeout(fetchWork, timeoutMs, controller).then(function (outcome) {
      if (myGen !== feedGen) return cachedFeed;
      var data = outcome && !outcome.timedOut && !outcome.aborted ? outcome.data : null;
      var valid = !!(data && data.status === "ok" && isFeedFresh(data, Date.now()));
      if (data && (!fromReconnect || valid)) {
        cachedFeed = data;
        cachedFeedAt = Date.now();
        feedInvalidated = !valid;
        reconnectFailed = false;
      } else {
        cachedFeed = null;
        cachedFeedAt = 0;
        feedInvalidated = true;
        if (fromReconnect || (outcome && outcome.timedOut)) reconnectFailed = true;
      }
      if (inflightAbort === controller) inflightAbort = null;
      if (inflightFeed === p) {
        inflightFeed = null;
        inflightIsReconnect = false;
      }
      return cachedFeed;
    }).catch(function () {
      if (myGen !== feedGen) return cachedFeed;
      cachedFeed = null;
      cachedFeedAt = 0;
      feedInvalidated = true;
      if (fromReconnect) reconnectFailed = true;
      if (inflightAbort === controller) inflightAbort = null;
      if (inflightFeed === p) {
        inflightFeed = null;
        inflightIsReconnect = false;
      }
      return null;
    });
    inflightFeed = p;
    inflightIsReconnect = fromReconnect;
    return p;
  }

  function isInlandKind(kind) {
    return kind === "lake" || kind === "river" || kind === "reservoir";
  }

  function cleanSpecAnswer(spec) {
    var a = String((spec && spec.answer) || "").trim();
    if (!a) return "";
    var area = spec && (spec.marineArea || spec.marine_area || spec.marine_area_code);
    if (area) {
      var ma = String(area).replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
      a = a.replace(new RegExp("\\s*\\u00b7\\s*MA\\s+" + ma, "ig"), "");
      a = a.replace(new RegExp("^MA\\s+" + ma + "\\s*\\u00b7\\s*", "ig"), "");
    }
    a = a.replace(/\s*\u00b7\s*check WDFW\s*$/i, "");
    return a.replace(/\s{2,}/g, " ").replace(/\s+\u00b7\s+$/g, "").trim();
  }

  function resolveCardHost(rootEl) {
    if (!rootEl) return null;
    if (rootEl.id === "card") return rootEl;
    if (typeof rootEl.closest === "function") {
      var found = rootEl.closest("#card");
      if (found) return found;
    }
    if (rootEl.parentNode && rootEl.parentNode.id === "card") return rootEl.parentNode;
    return null;
  }

  function isOpeningCardHost(rootEl, cardEl) {
    if (!cardEl || cardEl.hidden || cardEl.isConnected === false) return false;
    var opening = (cardEl.dataset && cardEl.dataset.opening === "1") ||
      (typeof cardEl.getAttribute === "function" && cardEl.getAttribute("data-opening") === "1");
    if (!opening) return false;
    if (cardEl !== rootEl && typeof cardEl.contains === "function" && !cardEl.contains(rootEl)) return false;
    if (typeof cardEl.getAttribute === "function" && typeof rootEl.getAttribute === "function") {
      var cTok = cardEl.getAttribute("data-rb-token");
      var rTok = rootEl.getAttribute("data-rb-token");
      if (cTok && rTok && cTok !== rTok) return false;
      var cPid = cardEl.getAttribute("data-rb-place-id");
      var rPid = rootEl.getAttribute("data-rb-place-id");
      if (cPid && rPid && cPid !== rPid) return false;
    }
    return true;
  }

  function isCardCurrent(b) {
    if (!b || !b.rootEl || b.rootEl.isConnected === false) return false;
    if (b.host && b.host.isConnected === false) return false;
    var container = typeof b.rootEl.closest === "function" ? b.rootEl.closest("#card") : null;
    if (container) {
      if (container.hidden || container.isConnected === false) return false;
      var cState = typeof container.getAttribute === "function" ? container.getAttribute("data-card-state") : null;
      if (cState != null && cState !== "" && cState !== "opening" && cState !== "open") return false;
    }
    var cardEl = b.cardEl || resolveCardHost(b.rootEl);
    if (typeof b.isStillCurrent === "function") {
      if (b.isStillCurrent()) return true;
      return !!(cardEl && isOpeningCardHost(b.rootEl, cardEl));
    }
    if (cardEl && cardEl !== container) {
      if (cardEl.hidden || cardEl.isConnected === false) return false;
      if (cardEl.classList && typeof cardEl.classList.contains === "function") {
        if (!cardEl.classList.contains("open") && !isOpeningCardHost(b.rootEl, cardEl)) return false;
      }
    }
    return true;
  }

  function feedNeedsRefresh(nowMs) {
    var now = nowMs == null ? Date.now() : nowMs;
    if (!cachedFeed) return true;
    if (feedInvalidated) return true;
    if (!isFeedFresh(cachedFeed, now)) return true;
    if (!(cachedFeedAt > 0) || cachedFeedAt > now || now - cachedFeedAt >= FEED_TTL_MS) return true;
    return false;
  }

  function applyCardEval(b, explicitFeed) {
    if (!isCardCurrent(b)) return false;
    var usesLiveFeed = b.spec.emergencyFeed === undefined && !root.SalishEmergencyFeed;
    var isOffline = typeof navigator !== "undefined" && navigator && navigator.onLine === false;
    var pendingRevalidation = usesLiveFeed && (isOffline || feedInvalidated || !!inflightFeed);
    var feedArg = b.spec.emergencyFeed !== undefined ? b.spec.emergencyFeed : (pendingRevalidation ? null : explicitFeed);
    var res = evaluateForSpec(b.spec, feedArg, b.spec.emergencyOpts);
    var useUnavailable = usesLiveFeed && reconnectFailed && !cachedFeed;
    if (useUnavailable && res.status === "unverified" && !isDateUnverifiedReason(res.reason)) {
      res = Object.assign({}, res, {
        status: "unavailable",
        unavailable: true,
        suppressOpen: true,
        label: UNAVAILABLE_COPY
      });
    }
    var nextHtml = renderBannerHTML(res);
    if (b.host.innerHTML !== nextHtml) b.host.innerHTML = nextHtml;
    var summary = reconSummary(res, isOffline, b.spec);
    var chip = b.rootEl.querySelector("[data-rb-rules-chip]");
    var alert = b.rootEl.querySelector("[data-rb-cond-alert]");
    var date = b.rootEl.querySelector("[data-rb-rules-date]");
    if (chip) {
      chip.innerHTML = "<b>Rules</b> " + esc(summary.chip);
      chip.className = "rb-lchip " + (summary.chip === "Active" ? "alert" : "warn");
    }
    if (alert) alert.textContent = summary.alert;
    if (date) date.textContent = summary.date;
    var ans = (b.ans && b.ans.isConnected !== false)
      ? b.ans
      : (b.rootEl.querySelector ? b.rootEl.querySelector("[data-rb-answer]") : null);
    if (ans) {
      b.ans = ans;
      if (isInlandKind(b.spec.kind)) {
        var specClosed = !!(b.spec.answerTone === "closed" || (b.spec.when && b.spec.when.banner && b.spec.when.banner.closed));
        var restricted = specClosed || res.status === "active_rule" || res.status === "unavailable";
        var curInland = ans.textContent || "";
        if (!b.baseAnswer && curInland && curInland !== UNAVAILABLE_COPY && curInland !== UNVERIFIED_COPY &&
            curInland !== ACTIVE_COPY && curInland !== SCHEDULED_COPY &&
            curInland !== "Restriction noted. Verify this reach with WDFW." &&
            curInland !== "Check local WDFW rules before fishing.") {
          b.baseAnswer = curInland;
        }
        var nextInland;
        if (res.status === "unavailable") {
          nextInland = UNAVAILABLE_COPY;
        } else if (restricted) {
          nextInland = "Restriction noted. Verify this reach with WDFW.";
        } else if (res.status === "unverified") {
          var preserved = b.baseAnswer || curInland;
          if (preserved && !(res.suppressOpen && suppressesOpenText(preserved))) {
            nextInland = preserved;
          } else {
            nextInland = "Check local WDFW rules before fishing.";
          }
        } else {
          nextInland = "Check local WDFW rules before fishing.";
        }
        if (ans.textContent !== nextInland) ans.textContent = nextInland;
        if (ans.classList && typeof ans.classList.toggle === "function") ans.classList.toggle("closed", restricted);
      } else if (res.suppressOpen) {
        var cur = ans.textContent || "";
        if (suppressesOpenText(cur)) {
          if (!b.baseAnswer) b.baseAnswer = cur;
          ans.textContent = res.label;
        } else if ((cur === UNVERIFIED_COPY || cur === ACTIVE_COPY || cur === UNAVAILABLE_COPY || cur === SCHEDULED_COPY) && b.baseAnswer) {
          ans.textContent = res.label;
        }
      } else if (b.baseAnswer && (ans.textContent === UNVERIFIED_COPY || ans.textContent === ACTIVE_COPY || ans.textContent === UNAVAILABLE_COPY || ans.textContent === SCHEDULED_COPY)) {
        ans.textContent = b.baseAnswer;
      }
    }
    return true;
  }

  function ensureTimeWired() {
    if (timeWired) return;
    if (root && root.SalishTime && typeof root.SalishTime.onChange === "function") {
      timeWired = true;
      root.SalishTime.onChange(function () { refreshActiveCards(false); });
    }
  }

  function pruneActiveCards() {
    var kept = [];
    for (var i = 0; i < activeCards.length; i++) {
      if (isCardCurrent(activeCards[i])) kept.push(activeCards[i]);
    }
    activeCards = kept;
    if (!activeCards.length && sweepTimer != null) {
      var clr = typeof clearInterval === "function" ? clearInterval : (root && root.clearInterval);
      if (typeof clr === "function") clr(sweepTimer);
      sweepTimer = null;
    }
    return activeCards;
  }

  function refreshActiveCards(allowNetwork, opts) {
    ensureTimeWired();
    var o = opts || {};
    var kept = pruneActiveCards();
    var needFetch = false;
    var now = Date.now();
    for (var i = 0; i < kept.length; i++) {
      var b = kept[i];
      applyCardEval(b);
      if (allowNetwork && b.spec.emergencyFeed === undefined && !root.SalishEmergencyFeed && (o.force || feedNeedsRefresh(now))) {
        needFetch = true;
      }
    }
    var isOnline = typeof navigator === "undefined" || !navigator || navigator.onLine !== false;
    if (needFetch && isOnline) {
      var rp = loadFeed(null, { force: !!o.force, fromReconnect: !!o.fromReconnect });
      var rGen = feedGen;
      rp.then(function () {
        if (rGen !== feedGen) return;
        var current = pruneActiveCards();
        for (var j = 0; j < current.length; j++) {
          applyCardEval(current[j]);
        }
      }).catch(function () {});
    }
  }

  var onlineRefreshPending = false;
  function onEmergencyOnline() {
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    if (inflightFeed && inflightIsReconnect) return;
    if (onlineRefreshPending) return;
    onlineRefreshPending = true;
    Promise.resolve().then(function () { onlineRefreshPending = false; });
    pruneActiveCards();
    if (!activeCards.length && !cachedFeed && !reconnectFailed && !feedInvalidated && !inflightFeed) return;
    invalidateInflight();
    feedInvalidated = true;
    cachedFeedAt = 0;
    if (activeCards.length) refreshActiveCards(true, { force: true, fromReconnect: true });
    else loadFeed(null, { force: true, fromReconnect: true }).catch(function () {});
  }

  function ensureLifecycleWired() {
    ensureTimeWired();
    if (!lifecycleWired) {
      lifecycleWired = true;
      if (root && typeof root.addEventListener === "function") {
        root.addEventListener("salish:time", function () { refreshActiveCards(false); });
        root.addEventListener("salish:plan", function () { refreshActiveCards(false); });
        root.addEventListener("popstate", function () { refreshActiveCards(false); });
        root.addEventListener("pageshow", onEmergencyOnline);
        root.addEventListener("online", onEmergencyOnline);
        root.addEventListener("salish:online", onEmergencyOnline);
        root.addEventListener("offline", function () {
          onlineRefreshPending = false;
          invalidateInflight();
          feedInvalidated = true;
          cachedFeedAt = 0;
          refreshActiveCards(false);
        });
      }
      var doc = (typeof document !== "undefined" && document) || (root && root.document) || null;
      if (doc && typeof doc.addEventListener === "function") {
        doc.addEventListener("visibilitychange", function () {
          var visible = doc.visibilityState ? doc.visibilityState === "visible" : !doc.hidden;
          if (visible) onEmergencyOnline();
        });
      }
    }
    if (sweepTimer == null && activeCards.length) {
      var setInt = typeof setInterval === "function" ? setInterval : (root && typeof root.setInterval === "function" ? root.setInterval : null);
      if (typeof setInt === "function") {
        sweepTimer = setInt(function () {
          var doc = (typeof document !== "undefined" && document) || (root && root.document) || null;
          var visible = !doc || (doc.visibilityState ? doc.visibilityState === "visible" : !doc.hidden);
          if (visible) refreshActiveCards(true);
        }, 60000);
        if (sweepTimer && typeof sweepTimer.unref === "function") sweepTimer.unref();
      }
    }
  }

  function hydrateReconCard(rootEl, spec, isStillCurrent) {
    if (!rootEl || !spec) return;
    var host = rootEl.querySelector("[data-rb-emergency-host]");
    if (!host) return;
    var ans = rootEl.querySelector("[data-rb-answer]");
    var curAns = (ans && ans.textContent) || "";
    var baseAnswer = "";
    if (curAns && curAns !== UNVERIFIED_COPY && curAns !== ACTIVE_COPY && curAns !== UNAVAILABLE_COPY && curAns !== SCHEDULED_COPY) {
      baseAnswer = curAns;
    } else if (/\b(?:open|clear|no\s+restrictions?)\b/i.test(String(spec.answer || ""))) {
      baseAnswer = cleanSpecAnswer(spec);
    }
    var kept = [];
    for (var i = 0; i < activeCards.length; i++) {
      if (activeCards[i].rootEl !== rootEl && isCardCurrent(activeCards[i])) {
        kept.push(activeCards[i]);
      }
    }
    var binding = {
      rootEl: rootEl,
      cardEl: resolveCardHost(rootEl),
      host: host,
      ans: ans,
      baseAnswer: baseAnswer,
      spec: spec,
      isStillCurrent: isStillCurrent
    };
    kept.push(binding);
    activeCards = kept;
    ensureLifecycleWired();
    applyCardEval(binding);
    if (spec.emergencyFeed !== undefined || root.SalishEmergencyFeed) return;
    var isOnline = typeof navigator === "undefined" || !navigator || navigator.onLine !== false;
    if (!isOnline || (!inflightFeed && !feedNeedsRefresh(Date.now()))) return;
    var p = loadFeed();
    var reqFeedGen = feedGen;
    p.then(function () {
      if (reqFeedGen !== feedGen || !isCardCurrent(binding)) return;
      applyCardEval(binding);
    }).catch(function () {});
  }

  root.SalishEmergency = {
    FEED_URL: FEED_URL,
    SOURCE_URL: SOURCE_URL,
    MAX_AGE_MS: MAX_AGE_MS,
    UNVERIFIED_COPY: UNVERIFIED_COPY,
    UNAVAILABLE_COPY: UNAVAILABLE_COPY,
    SCHEDULED_COPY: SCHEDULED_COPY,
    DATE_UNVERIFIED_COPY: DATE_UNVERIFIED_COPY,
    ptDate: ptDate,
    resolveTripDate: resolveTripDate,
    isValidDateString: isValidDateString,
    isFeedFresh: isFeedFresh,
    isNoticeMapped: isNoticeMapped,
    normalizeScope: normalizeScope,
    extractMarineAreasFromText: extractMarineAreasFromText,
    classifyNoticeDate: classifyNoticeDate,
    noticeMatchesTarget: noticeMatchesTarget,
    evaluate: evaluate,
    canShowOpen: canShowOpen,
    summarizeForFinder: summarizeForFinder,
    targetFromReconSpec: targetFromReconSpec,
    evaluateForSpec: evaluateForSpec,
    renderBannerHTML: renderBannerHTML,
    reconSummary: reconSummary,
    setFeed: setFeed,
    getFeed: getFeed,
    loadFeed: loadFeed,
    hydrateReconCard: hydrateReconCard,
    suppressesOpenText: suppressesOpenText
  };
})(typeof window !== "undefined" ? window : globalThis);
