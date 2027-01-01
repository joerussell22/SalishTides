// SalishTides map: NOAA chart depths over a free base map, NOAA current
// stations with slack times, live NDBC wind, the nearest NOAA tide station's
// tides and moon phase.
// Tapping a marker opens a spot card: a zoomed NOAA chart of the area, the
// current right now in words, and a 24-hour chart from NOAA's 30-minute
// predictions. Data files are relative (./data/...) for GitHub Pages.
(function () {
  "use strict";
  // ST29-RECON-01-BUILD-A: minimal reversible preview flag latch (?recon_preview=a, default OFF).
  var reconASavedState = null, reconALastAnchor = null, reconAClosingCond = false;
  function reconAIsOn() {
    try {
      if (typeof window !== "undefined" && window.__ST_RECON_A) return true;
      if (typeof document !== "undefined" && document.documentElement &&
          typeof document.documentElement.getAttribute === "function" &&
          document.documentElement.getAttribute("data-st-recon-a") === "1") return true;
    } catch (e) {}
    return false;
  }
  (function initReconAFlag() {
    var on = false;
    try {
      on = (typeof location !== "undefined" && typeof URLSearchParams === "function" &&
        new URLSearchParams(location.search || "").get("recon_preview") === "a");
    } catch (e) { on = false; }
    if (!on) return;
    try { if (typeof window !== "undefined") window.__ST_RECON_A = true; } catch (e) {}
    try {
      if (typeof document !== "undefined" && document.documentElement &&
          typeof document.documentElement.setAttribute === "function") {
        document.documentElement.setAttribute("data-st-recon-a", "1");
      }
    } catch (e) {}
  })();
  function reconASanitizeAnchor(ctx) {
    if (!ctx || typeof ctx !== "object") return null;
    if (ctx.isPrivate) {
      return { kind: "private", id: "private", name: "", waterType: "private", isPrivate: true, lat: null, lon: null };
    }
    var wt = ctx.waterType === "lake" || ctx.waterType === "river" || ctx.waterType === "salt" ? ctx.waterType : "salt";
    var rawId = typeof ctx.id === "string" && ctx.id ? ctx.id : "";
    if (rawId && (wt === "lake" || wt === "river")) rawId = rawId.replace(/^water:/, "");
    var out = {
      kind: typeof ctx.kind === "string" && ctx.kind ? ctx.kind : "spot",
      id: rawId,
      name: typeof ctx.name === "string" ? ctx.name.trim() : "",
      waterType: wt,
      lat: typeof ctx.lat === "number" && Number.isFinite(ctx.lat) ? ctx.lat : null,
      lon: typeof ctx.lon === "number" && Number.isFinite(ctx.lon) ? ctx.lon : null,
      isPrivate: false
    };
    if (ctx.unmapped === true) out.unmapped = true;
    if (typeof ctx.stationId === "string" && ctx.stationId) out.stationId = ctx.stationId;
    if (typeof ctx.marineArea === "string" && ctx.marineArea) out.marineArea = ctx.marineArea;
    return out;
  }
  function reconACardEl() {
    return (typeof card !== "undefined" && card) ||
      (typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("card") : null);
  }
  function reconACondMode(cardOpen) {
    var w = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : 0;
    return (w >= 1280 && !!cardOpen) ? "both" : "conditions";
  }
  function reconASetCondMode(mode) {
    try {
      if (typeof document !== "undefined" && document.documentElement &&
          typeof document.documentElement.setAttribute === "function") {
        document.documentElement.setAttribute("data-st-cond-mode", mode);
      }
    } catch (e) {}
  }
  function reconAOpenConditions(anchorCtx) {
    if (!reconAIsOn()) return false;
    var condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
    var ae = typeof document !== "undefined" ? document.activeElement : null;
    var focusInCond = !!(condPanel && ae && typeof condPanel.contains === "function" && condPanel.contains(ae));
    var cardEl = reconACardEl();
    var isCardOpen = !!(cardEl && !cardEl.hidden && cardEl.classList &&
      (cardEl.classList.contains("open") || (cardEl.dataset && cardEl.dataset.opening === "1")));
    var wlSheet = typeof document !== "undefined" && typeof document.querySelector === "function"
      ? document.querySelector("#waters .wl-sheet") : null;
    var isWlSheetOpen = !!(wlSheet && !wlSheet.hidden);
    if (!focusInCond || !reconASavedState) {
      var cardScroll = cardEl && typeof cardEl.querySelector === "function" ? cardEl.querySelector(".card-scroll") : null;
      reconASavedState = {
        focusEl: ae || null,
        scrollTop: cardScroll ? (cardScroll.scrollTop || 0) : (cardEl ? (cardEl.scrollTop || 0) : 0),
        spotRef: typeof activeCardRef !== "undefined" ? activeCardRef : null,
        cardOpen: isCardOpen,
        wlSheetEl: isWlSheetOpen ? wlSheet : null,
        wlSheetOpen: isWlSheetOpen,
        wlSheetScrollTop: isWlSheetOpen ? (wlSheet.scrollTop || 0) : 0
      };
    }
    reconASetCondMode(reconACondMode(reconASavedState.cardOpen));
    var safeAnchor = anchorCtx ? reconASanitizeAnchor(anchorCtx) : null;
    if (safeAnchor) reconALastAnchor = safeAnchor;
    if (typeof window !== "undefined" && window.SalishConditionsA && typeof window.SalishConditionsA.open === "function") {
      try { window.SalishConditionsA.open(safeAnchor || reconALastAnchor || undefined); } catch (e) {}
    }
    var condPill = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPill") : null;
    if (condPill && typeof condPill.setAttribute === "function") condPill.setAttribute("aria-expanded", "true");
    condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : condPanel;
    if (condPanel) {
      var heading = (typeof condPanel.querySelector === "function" &&
        condPanel.querySelector("h2, h3, [data-st-cond-heading], .st-cond-title")) || condPanel;
      if (heading && typeof heading.focus === "function") {
        if (typeof heading.getAttribute === "function" && heading.getAttribute("tabindex") == null &&
            typeof heading.setAttribute === "function") {
          heading.setAttribute("tabindex", "-1");
        }
        try { heading.focus({ preventScroll: true }); } catch (e) { try { heading.focus(); } catch (e2) {} }
      }
    }
    return true;
  }
  function reconACloseConditions(restoreSpot) {
    if (!reconAIsOn() || reconAClosingCond) return false;
    reconAClosingCond = true;
    try {
      if (typeof window !== "undefined" && window.SalishConditionsA && typeof window.SalishConditionsA.close === "function") {
        try { window.SalishConditionsA.close(); } catch (e) {}
      }
      var condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
      var wasFocusedInCond = !!(condPanel && typeof document !== "undefined" && document.activeElement &&
        typeof condPanel.contains === "function" && condPanel.contains(document.activeElement));
      if (condPanel) {
        condPanel.hidden = true;
        if (condPanel.classList) condPanel.classList.remove("open");
      }
      var condPill = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPill") : null;
      if (condPill && typeof condPill.setAttribute === "function") condPill.setAttribute("aria-expanded", "false");
      reconASetCondMode("recon");
      var saved = reconASavedState;
      reconASavedState = null;
      if (restoreSpot && saved && saved.cardOpen) {
        var cardEl = reconACardEl();
        if (cardEl) {
          cardEl.hidden = false;
          if (cardEl.classList) cardEl.classList.add("open");
          var cardScroll = typeof cardEl.querySelector === "function" ? cardEl.querySelector(".card-scroll") : null;
          if (cardScroll) cardScroll.scrollTop = saved.scrollTop || 0;
          else cardEl.scrollTop = saved.scrollTop || 0;
          var focusTarget = null;
          if (saved.focusEl && saved.focusEl.isConnected && typeof saved.focusEl.focus === "function") {
            focusTarget = saved.focusEl;
          } else if (typeof cardEl.querySelector === "function") {
            focusTarget = cardEl.querySelector("[data-rb-open-conditions]") ||
              cardEl.querySelector(".card-ctrls .x") || cardEl.querySelector(".x");
          }
          if (focusTarget && typeof focusTarget.focus === "function") {
            try { focusTarget.focus({ preventScroll: true }); } catch (e) { try { focusTarget.focus(); } catch (e2) {} }
          }
        }
      } else if (restoreSpot && saved && saved.wlSheetOpen) {
        var wlEl = (saved.wlSheetEl && saved.wlSheetEl.isConnected) ? saved.wlSheetEl
          : (typeof document !== "undefined" && typeof document.querySelector === "function" ? document.querySelector("#waters .wl-sheet") : null);
        if (wlEl) {
          wlEl.hidden = false;
          wlEl.scrollTop = saved.wlSheetScrollTop || 0;
          var wlFocus = null;
          if (saved.focusEl && saved.focusEl.isConnected && typeof saved.focusEl.focus === "function") {
            wlFocus = saved.focusEl;
          } else if (typeof wlEl.querySelector === "function") {
            wlFocus = wlEl.querySelector("[data-rb-open-conditions]") || wlEl.querySelector(".ws-close") || wlEl.querySelector(".x");
          }
          if (wlFocus && typeof wlFocus.focus === "function") {
            try { wlFocus.focus({ preventScroll: true }); } catch (e) { try { wlFocus.focus(); } catch (e2) {} }
          }
        }
      } else if (restoreSpot && saved && saved.focusEl && saved.focusEl.isConnected && typeof saved.focusEl.focus === "function") {
        try { saved.focusEl.focus({ preventScroll: true }); } catch (e) { try { saved.focusEl.focus(); } catch (e2) {} }
      } else if (wasFocusedInCond && condPill && condPill.isConnected && typeof condPill.focus === "function") {
        try { condPill.focus({ preventScroll: true }); } catch (e) { try { condPill.focus(); } catch (e2) {} }
      }
      return true;
    } finally {
      reconAClosingCond = false;
    }
  }
  function reconAUseMapCenter() {
    if (!reconAIsOn()) return null;
    var lat = 47.80, lon = -122.46;
    try {
      var m = (typeof map !== "undefined" && map) || (typeof window !== "undefined" && window.SalishMap);
      if (m && typeof m.getCenter === "function") {
        var c = m.getCenter();
        if (c && typeof c.wrap === "function") c = c.wrap();
        if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
          lat = c.lat;
          lon = c.lng;
        }
      }
    } catch (e) {}
    var centerWaterType = "salt";
    try {
      var sh = typeof window !== "undefined" ? window.SalishHome : null;
      if ((sh && (sh.inland === true || sh.marine === false)) || lon > -121.0) {
        centerWaterType = "lake";
      }
    } catch (e) {}
    var ctx = { kind: "center", id: "map-center", name: "Map center", waterType: centerWaterType, lat: lat, lon: lon, isPrivate: false };
    reconALastAnchor = ctx;
    if (typeof window !== "undefined" && window.SalishConditionsA && typeof window.SalishConditionsA.setAnchor === "function") {
      try { window.SalishConditionsA.setAnchor(ctx); } catch (e) {}
    }
    return ctx;
  }
  function reconANotifySpot(anchorCtx) {
    if (!reconAIsOn() || !anchorCtx) return false;
    var safe = reconASanitizeAnchor(anchorCtx);
    if (!safe) return false;
    reconALastAnchor = safe;
    if (typeof window !== "undefined" && window.SalishConditionsA && typeof window.SalishConditionsA.setAnchor === "function") {
      try { window.SalishConditionsA.setAnchor(safe); } catch (e) {}
    }
    return true;
  }
  function reconAOnSpotOpened() {
    if (!reconAIsOn()) return;
    var condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
    if (!condPanel || condPanel.hidden) return;
    var w = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : 0;
    if (w >= 1280) {
      if (!reconASavedState) reconASavedState = { focusEl: null, scrollTop: 0, spotRef: typeof activeCardRef !== "undefined" ? activeCardRef : null, cardOpen: true };
      else reconASavedState.cardOpen = true;
      reconASetCondMode("both");
    } else {
      reconACloseConditions(false);
    }
  }
  function reconAOnSpotClosed() {
    if (!reconAIsOn()) return;
    var condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
    var condOpen = !!(condPanel && !condPanel.hidden);
    if (reconASavedState) reconASavedState.cardOpen = false;
    if (condOpen) {
      reconASetCondMode("conditions");
      if (!reconALastAnchor || reconALastAnchor.kind !== "center") {
        reconAUseMapCenter();
      }
    }
  }
  if (typeof window !== "undefined") {
    window.SalishReconA = {
      isOn: reconAIsOn,
      openConditions: reconAOpenConditions,
      closeConditions: reconACloseConditions,
      useMapCenter: reconAUseMapCenter,
      notifySpot: reconANotifySpot,
      getAnchor: function () { return reconALastAnchor; },
      getSavedState: function () { return reconASavedState; },
      onSpotOpened: reconAOnSpotOpened,
      onSpotClosed: reconAOnSpotClosed
    };
    window.SalishGetPreds = function () { return typeof predData !== "undefined" ? predData : null; };
    if (reconAIsOn() && typeof window.addEventListener === "function") {
      window.addEventListener("resize", function () {
        if (!reconAIsOn()) return;
        var condPanel = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
        if (!condPanel || condPanel.hidden) return;
        var cardEl = reconACardEl();
        var cardOpen = !!(reconASavedState && reconASavedState.cardOpen) ||
          !!(cardEl && !cardEl.hidden && cardEl.classList && cardEl.classList.contains("open"));
        reconASetCondMode(reconACondMode(cardOpen));
      });
    }
  }
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var CHART_EXPORT = "https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export";
  // Quiet chart (issue #63 + design audit R4): NOAA's ECDIS display categories 1
  // (base: coastline, depth areas, contours, piers) + 4 (other: soundings) with
  // layers=show:1,2,3 so rocks, kelp, obstructions, wrecks (layer 3), depths/soundings
  // (layer 2), and piers/mooring buoys (layer 1) all stay on water while layer 0
  // (ENC cell display borders) is omitted. The beach-line land mask (st-land-*) cuts
  // layer 1's beige land cleanly at the shoreline. The service ignores its own Night
  // ColorScheme, so the day chart is darkened in MapLibre instead (see CHART_PAINT).
  var CHART_DP = encodeURIComponent(JSON.stringify({ ECDISParameters: { version: "10.9.1", DynamicParameters: { Parameter: [{ name: "DisplayCategory", value: "1,4" }] } } }));
  var CHART = CHART_EXPORT + "?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true&f=image&layers=show:1,2,3&display_params=" + CHART_DP;
  // Dark chart: brightness-min > brightness-max inverts lightness (white water -> near
  // black, black soundings -> light), hue-rotate 180 puts the hues back (blue shallows
  // stay blue), low saturation turns the beige land a neutral dark grey. Opacity is
  // faint when zoomed out (where NOAA swaps between ENC cells of different scale and
  // their water tints meet in a straight line) and full from zoom 10.5, where anglers
  // read soundings, so the edge is a soft step, not a seam. Off in Layers if wanted.
  var CHART_PAINT = { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 10.5, 0.85], "raster-brightness-min": 0.84, "raster-brightness-max": 0.07,
    "raster-hue-rotate": 180, "raster-saturation": -0.9, "raster-contrast": -0.15 };
  var CHART_PAINT_LIGHT = { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.45, 10.5, 0.9], "raster-brightness-min": 0, "raster-brightness-max": 1,
    "raster-hue-rotate": 0, "raster-saturation": -0.12, "raster-contrast": 0.04 };
  var SAT = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
  var markers = { currents: [], wind: [] };
  var HOUR = 3600000;
  // The viewed moment: time.js's SalishTime (the sheet's date/hour scrubber), else real time.
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function clockMs(t) {
    if (window.SalishTime && typeof window.SalishTime.parse === "function") return window.SalishTime.parse(t);
    if (typeof parseTs === "function") return parseTs(t);
    return typeof t === "number" ? (Number.isFinite(t) ? t : NaN) : Date.parse(t);
  }
  function pt(t, withDay) {
    var ms = clockMs(t);
    if (!Number.isFinite(ms)) return "unknown";
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) :
      new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    if (!clock || clock === "unknown") return "unknown";
    if (!withDay) return clock;
    var wd = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" });
    return wd + " " + clock;
  }
  function short(t) { return pt(t); }
  function hourLabel(t) { return pt(t); }
  function compass(deg) {
    if (typeof deg !== "number" || !Number.isFinite(deg) || deg < 0 || deg > 360) return "";
    return COMPASS[Math.round((deg === 0 ? 0 : deg) / 22.5) % 16];
  }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
    return h ? h + " h " + (m % 60) + " min" : m + " min";
  }
  function arrow(deg) {
    return '<svg viewBox="0 0 24 24" style="transform:rotate(' + deg + 'deg)"><path d="M12 2 19 20 12 16 5 20Z" fill="currentColor"/></svg>';
  }
  function getJSON(url) {
    if (window.fetchOnce) return window.fetchOnce(url);
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  var bootData = null, bootStale = false;
  var BOOT_MAX_AGE = 2 * 3600000;
  function bootAgeMs(boot) {
    var iso = boot && (boot.as_of_iso || boot.as_of_utc || boot.generated_utc);
    var t = iso ? parseTs(iso) : NaN;
    return Number.isFinite(t) ? Date.now() - t : Infinity;
  }
  function alertRank(a) {
    var e = (a && a.event) || "";
    if (/Hurricane|Storm Warning/.test(e)) return 5;
    if (/Gale Warning|Warning/.test(e)) return 4;
    if (/Advisory/.test(e)) return 3;
    if (/Watch/.test(e)) return 2;
    return 1;
  }
  var TS_MIN_MS = Date.UTC(2000, 0, 1, 0, 0, 0), TS_MAX_MS = Date.UTC(2100, 0, 1, 0, 0, 0) - 1;
  var TS_ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;
  var TS_DUR_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
  function validCalendarYMD(y, m, d) {
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    var chk = new Date(Date.UTC(y, m - 1, d));
    return chk.getUTCFullYear() === y && chk.getUTCMonth() === m - 1 && chk.getUTCDate() === d;
  }
  function inTsBounds(ms, bounds) {
    if (!Number.isFinite(ms) || ms < TS_MIN_MS || ms > TS_MAX_MS) return false;
    if (!bounds) return true;
    if (bounds.invalid) return false;
    if (Number.isFinite(bounds.min) && ms < bounds.min) return false;
    if (Number.isFinite(bounds.max) && (bounds.exclusiveMax ? ms >= bounds.max : ms > bounds.max)) return false;
    return true;
  }
  function parseTs(v, bounds) {
    if (window.SalishTime && typeof window.SalishTime.parse === "function") return window.SalishTime.parse(v, bounds);
    var ms = NaN;
    if (typeof v === "number") ms = v;
    else if (v instanceof Date || Object.prototype.toString.call(v) === "[object Date]") ms = v.getTime();
    else if (typeof v === "string") {
      var s = v.trim(), m = TS_ISO_RE.exec(s);
      if (!m || !validCalendarYMD(+m[1], +m[2], +m[3])) return NaN;
      if (m[4] != null) {
        var hh = +m[4], mi = +m[5], ss = m[6] != null ? +m[6] : 0;
        if (hh > 23 || mi > 59 || ss > 59) return NaN;
        if (m[8] && m[8] !== "Z" && m[8] !== "z") {
          var off = m[8].slice(1).replace(":", "");
          if (+off.slice(0, 2) > 23 || +off.slice(2, 4) > 59) return NaN;
        }
      }
      ms = Date.parse(s);
    } else return NaN;
    return inTsBounds(ms, bounds) ? ms : NaN;
  }
  function parseTsInterval(str) {
    if (window.SalishTime && typeof window.SalishTime.parseInterval === "function") return window.SalishTime.parseInterval(str);
    if (typeof str !== "string") return null;
    var s = str.trim(), slash = s.indexOf("/");
    if (slash < 0 || s.indexOf("/", slash + 1) >= 0) return null;
    var start = parseTs(s.slice(0, slash)), dm = TS_DUR_RE.exec(s.slice(slash + 1));
    if (!Number.isFinite(start) || !dm || (dm[1] == null && dm[2] == null && dm[3] == null && dm[4] == null)) return null;
    var durMs = (((+(dm[1] || 0) * 24 + +(dm[2] || 0)) * 60 + +(dm[3] || 0)) * 60 + +(dm[4] || 0)) * 1000;
    if (!Number.isFinite(durMs) || durMs <= 0 || start + durMs > TS_MAX_MS + 1) return null;
    return { min: start, max: start + durMs, exclusiveMax: true };
  }
  var MAX_FUTURE_SKEW_MS = 5 * 60000;
  function strictNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? (v === 0 ? 0 : v) : NaN;
    if (typeof v === "string") {
      var s = v.trim();
      if (!s) return NaN;
      var n = Number(s);
      return Number.isFinite(n) ? (n === 0 ? 0 : n) : NaN;
    }
    return NaN;
  }
  function hasNonBlankField(o, key) {
    return !!(o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, key) && o[key] != null && String(o[key]).trim() !== "");
  }
  function isFeedGeneratedInvalid(o, nowMs) {
    if (!o || typeof o !== "object") return false;
    var now = nowMs != null ? nowMs : Date.now();
    var raw = hasNonBlankField(o, "generated_utc") ? o.generated_utc
      : hasNonBlankField(o, "as_of_iso") ? o.as_of_iso
      : hasNonBlankField(o, "as_of_utc") ? o.as_of_utc
      : null;
    if (raw == null) return false;
    var ms = parseTs(raw);
    return !Number.isFinite(ms) || ms > now + MAX_FUTURE_SKEW_MS;
  }
  function coverageBoundsFor(obj, parent, kind) {
    function fromOne(o) {
      if (!o || typeof o !== "object") return null;
      if (isFeedGeneratedInvalid(o)) return { invalid: true };
      if (o.validTimes !== undefined) return parseTsInterval(o.validTimes) || { invalid: true };
      var hasMin = o.valid_from_utc !== undefined || o.coverage_start_utc !== undefined || o.start_utc !== undefined;
      var hasMax = o.valid_to_utc !== undefined || o.coverage_end_utc !== undefined || o.end_utc !== undefined;
      if (hasMin || hasMax) {
        var rMin = o.valid_from_utc !== undefined ? o.valid_from_utc : o.coverage_start_utc !== undefined ? o.coverage_start_utc : o.start_utc;
        var rMax = o.valid_to_utc !== undefined ? o.valid_to_utc : o.coverage_end_utc !== undefined ? o.coverage_end_utc : o.end_utc;
        var mn = hasMin && rMin != null ? parseTs(rMin) : NaN;
        var mx = hasMax && rMax != null ? parseTs(rMax) : NaN;
        if ((hasMin && rMin != null && !Number.isFinite(mn)) || (hasMax && rMax != null && !Number.isFinite(mx))) return { invalid: true };
        if (Number.isFinite(mn) && Number.isFinite(mx) && mn > mx) return { invalid: true };
        return { min: mn, max: mx, exclusiveMax: false };
      }
      var gen = parseTs(o.generated_utc || o.as_of_utc || o.as_of_iso);
      if (!Number.isFinite(gen)) return null;
      var lookback = typeof o.lookback_hours === "number" && Number.isFinite(o.lookback_hours) && o.lookback_hours >= 0 ? o.lookback_hours : 12;
      if (kind === "series" && typeof o.series_hours === "number" && Number.isFinite(o.series_hours) && o.series_hours > 0) {
        return { min: gen - lookback * HOUR, max: gen + o.series_hours * HOUR, exclusiveMax: false };
      }
      var spanH = typeof o.range_hours === "number" && Number.isFinite(o.range_hours) && o.range_hours > 0 ? o.range_hours
        : typeof o.coverage_hours === "number" && Number.isFinite(o.coverage_hours) && o.coverage_hours > 0 ? o.coverage_hours
        : (kind !== "series" && typeof o.event_days === "number" && Number.isFinite(o.event_days) && o.event_days > 0 ? o.event_days * 24 : NaN);
      if (Number.isFinite(spanH)) return { min: gen - lookback * HOUR, max: gen + spanH * HOUR, exclusiveMax: false };
      return null;
    }
    var a = fromOne(obj), b = fromOne(parent);
    if (!a) return b;
    if (!b) return a;
    if (a.invalid || b.invalid) return { invalid: true };
    var min = Number.isFinite(a.min) && Number.isFinite(b.min) ? Math.max(a.min, b.min) : (Number.isFinite(a.min) ? a.min : b.min);
    var max = NaN, exc = false;
    if (Number.isFinite(a.max) && Number.isFinite(b.max)) {
      if (a.max < b.max) { max = a.max; exc = !!a.exclusiveMax; }
      else if (b.max < a.max) { max = b.max; exc = !!b.exclusiveMax; }
      else { max = a.max; exc = !!(a.exclusiveMax || b.exclusiveMax); }
    } else if (Number.isFinite(a.max)) { max = a.max; exc = !!a.exclusiveMax; }
    else if (Number.isFinite(b.max)) { max = b.max; exc = !!b.exclusiveMax; }
    if (Number.isFinite(min) && Number.isFinite(max) && (exc ? min >= max : min > max)) return { invalid: true };
    return { min: min, max: max, exclusiveMax: exc };
  }
  function resolveAlertEnd(a) {
    if (!a || typeof a !== "object") return { str: "", ms: NaN, malformed: false };
    var hasEnds = a.ends != null && String(a.ends).trim() !== "";
    var hasExp = a.expires != null && String(a.expires).trim() !== "";
    if (hasEnds) {
      var ems = parseTs(a.ends);
      if (Number.isFinite(ems)) return { str: a.ends, ms: ems, malformed: false };
      if (hasExp) {
        var xms = parseTs(a.expires);
        if (Number.isFinite(xms)) return { str: a.expires, ms: xms, malformed: false };
      }
      return { str: "", ms: NaN, malformed: true };
    }
    if (hasExp) {
      var xms2 = parseTs(a.expires);
      if (Number.isFinite(xms2)) return { str: a.expires, ms: xms2, malformed: false };
      return { str: "", ms: NaN, malformed: true };
    }
    return { str: "", ms: NaN, malformed: false };
  }
  function sameAlertIdentity(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id) return String(a.id) === String(b.id);
    var ea = String(a.event || "").trim().toLowerCase(), eb = String(b.event || "").trim().toLowerCase();
    if (!ea || !eb || ea !== eb) return false;
    if (a.zone && b.zone) return String(a.zone) === String(b.zone);
    return true;
  }
  function normalizeAlertList(rawList, now) {
    var list = Array.isArray(rawList) ? rawList : [];
    var valid = [], malformed = [], expiredCount = 0;
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (!a || typeof a !== "object" || !a.event) {
        malformed.push(a);
        continue;
      }
      if (a.status && a.status !== "Actual") continue;
      var end = resolveAlertEnd(a);
      if (end.malformed) {
        malformed.push(a);
        continue;
      }
      if (Number.isFinite(end.ms) && end.ms <= now) {
        expiredCount++;
        continue;
      }
      valid.push(a);
    }
    var norm = window.SalishWeather && window.SalishWeather.normalizeAlerts
      ? window.SalishWeather.normalizeAlerts(valid, now, true)
      : (function () {
          var seen = {};
          return valid.slice().sort(function (a, b) {
            return (alertRank(b) - alertRank(a)) || ((resolveAlertEnd(a).ms || Infinity) - (resolveAlertEnd(b).ms || Infinity));
          }).filter(function (a) {
            var k = String(a.event).trim().toLowerCase() + "|" + resolveAlertEnd(a).str;
            if (seen[k]) return false; seen[k] = 1; return true;
          });
        })();
    return { valid: norm, malformed: malformed, hadMalformed: malformed.length > 0, hadExpired: expiredCount > 0 };
  }
  var VALID_ALERT_SCOPES = { marine: 1, marine_unverified: 1, point: 1, unknown: 1 };
  function escAlertHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function isValidNwsUrl(url) {
    return typeof url === "string" && /^https:\/\/(?:[a-z0-9-]+\.)?weather\.gov(?:\/[^\s"'<>]*)?$/i.test(url.trim());
  }
  function isKnownSaltwaterPoint(lat, lon) {
    var hasLL = Number.isFinite(lat) && Number.isFinite(lon);
    var key = hasLL ? ((+lat).toFixed(4) + "," + (+lon).toFixed(4)) : "";
    if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget && Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon)) {
      if (!hasLL || ((+selectedOverviewTarget.lat).toFixed(4) + "," + (+selectedOverviewTarget.lon).toFixed(4)) === key) {
        return selectedOverviewTarget.is_marine === true;
      }
    }
    var home = typeof window !== "undefined" && window.SalishHome;
    if (home && Number.isFinite(home.lat) && Number.isFinite(home.lon)) {
      if (!hasLL || ((+home.lat).toFixed(4) + "," + (+home.lon).toFixed(4)) === key) {
        if (home.inland === true || home.marine === false) return false;
        if (home.inland === false || home.marine === true) return true;
        return !!(home.id || home.tide);
      }
    }
    return false;
  }
  function resolveAlertScope(opts, list) {
    opts = opts || {};
    var arr = Array.isArray(list) ? list : [];
    var hasMarineZone = typeof opts.zone === "string" && /^PZZ\d{3}$/.test(opts.zone);
    var hasMarineAlert = arr.some(function (a) { return !!(a && (a.marine === true || a.__marine === true)); });
    if (hasMarineZone || hasMarineAlert) return "marine";
    if (typeof opts.scope === "string" && Object.prototype.hasOwnProperty.call(VALID_ALERT_SCOPES, opts.scope)) {
      return opts.scope;
    }
    if (opts.boot && !opts.elsewhere) return "marine";
    return "unknown";
  }
  function resolveAlertVerifyUrl(opts, scope) {
    opts = opts || {};
    if (isValidNwsUrl(opts.verifyUrl)) return opts.verifyUrl.trim();
    var office = typeof opts.office === "string" ? opts.office.trim().toUpperCase() : "";
    if (scope === "marine" && (office === "SEW" || (opts.boot && !opts.elsewhere))) {
      return "https://www.weather.gov/sew/";
    }
    if (Number.isFinite(opts.lat) && Number.isFinite(opts.lon)) {
      return "https://forecast.weather.gov/MapClick.php?lat=" + (+opts.lat).toFixed(3) + "&lon=" + (+opts.lon).toFixed(3);
    }
    return "https://www.weather.gov/";
  }
  var weatherSeen = false, savedBootAlerts = null;
  var alertSnapshot = null, ALERT_TTL = 30 * 60000;
  function alertPoint() {
    if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget &&
        Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon)) {
      return (+selectedOverviewTarget.lat).toFixed(4) + "," + (+selectedOverviewTarget.lon).toFixed(4);
    }
    if (typeof map === "undefined" || !map || typeof map.getCenter !== "function") return "";
    var p = map.getCenter();
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return "";
    return (+p.lat).toFixed(4) + "," + (+p.lng).toFixed(4);
  }
  function renderAlertsRow(list, opts) {
    opts = Object.assign({}, opts || {});
    if (typeof statewideOverview !== "undefined" && statewideOverview) {
      alertSnapshot = null;
      savedBootAlerts = null;
      var ovAlertRow = document.getElementById("alertRow"), ovAlertEl = document.getElementById("alertNow");
      if (ovAlertRow) ovAlertRow.hidden = true;
      if (ovAlertEl) ovAlertEl.textContent = "";
      return;
    }
    var point = alertPoint(), now = Date.now();
    if (opts.boot && weatherSeen) return; // a late snapshot never replaces a point check
    if (opts.boot && typeof map !== "undefined" && map && typeof kmBetween === "function" && typeof waterPoint === "function" && kmBetween(waterPoint(), { lat: 47.80, lon: -122.46 }) > 0.05) {
      list = [];
      opts.elsewhere = true;
      opts.failed = true;
      opts.asOf = "";
      opts.checkedAt = 0;
      opts.scope = "unknown";
      opts.zone = "";
      opts.office = "";
      opts.lat = null;
      opts.lon = null;
      opts.verifyUrl = "";
      opts.verifyLabel = "";
      opts.marineVerifyUrl = "";
    }
    var prevSnap = alertSnapshot && alertSnapshot.point === point ? alertSnapshot : null;
    var prevValid = prevSnap ? normalizeAlertList(prevSnap.list, now).valid : [];
    var inc = normalizeAlertList(list, now);
    var nextList = inc.valid.slice();
    var retainedPrior = false;
    if (opts.boot) {
      if (prevValid.length && (opts.failed || inc.hadMalformed)) {
        prevValid.forEach(function (p) {
          var replaced = nextList.some(function (n) { return sameAlertIdentity(p, n); });
          if (replaced) return;
          var keep = !!opts.failed || inc.malformed.some(function (m) {
            return !m || !m.event || sameAlertIdentity(p, m);
          });
          if (keep) { nextList.push(p); retainedPrior = true; }
        });
      }
      if (retainedPrior) {
        nextList = normalizeAlertList(nextList, now).valid;
        var prevBootScope = resolveAlertScope(prevSnap.opts, nextList);
        opts = Object.assign({}, opts, {
          failed: true,
          degraded: true,
          asOf: prevSnap.opts.asOf || opts.asOf || "",
          checkedAt: prevSnap.opts.checkedAt || 0,
          scope: prevBootScope,
          zone: prevSnap.opts.zone || opts.zone || "",
          office: prevSnap.opts.office || opts.office || "",
          lat: Number.isFinite(prevSnap.opts.lat) ? prevSnap.opts.lat : opts.lat,
          lon: Number.isFinite(prevSnap.opts.lon) ? prevSnap.opts.lon : opts.lon,
          verifyUrl: prevSnap.opts.verifyUrl || opts.verifyUrl || "",
          verifyLabel: prevSnap.opts.verifyLabel || opts.verifyLabel || "",
          marineVerifyUrl: prevSnap.opts.marineVerifyUrl || opts.marineVerifyUrl || ""
        });
      } else if (inc.hadMalformed) {
        opts.failed = true;
        opts.degraded = true;
      }
    } else {
      weatherSeen = true;
      // Only a bare same-place feed failure may retain a labelled snapshot.
      // An explicit zone result, invalidation or degraded event supersedes it.
      if (savedBootAlerts && savedBootAlerts.point === point && opts.failed &&
          !opts.degraded && opts.current == null && !nextList.length && !inc.hadMalformed) {
        nextList = normalizeAlertList(savedBootAlerts.list, now).valid;
        opts = {
          boot: !!savedBootAlerts.opts.boot,
          elsewhere: !!savedBootAlerts.opts.elsewhere,
          failed: true,
          degraded: true,
          asOf: savedBootAlerts.opts.asOf,
          checkedAt: savedBootAlerts.opts.checkedAt,
          scope: resolveAlertScope(savedBootAlerts.opts, nextList),
          zone: savedBootAlerts.opts.zone || "",
          office: savedBootAlerts.opts.office || "",
          lat: savedBootAlerts.opts.lat,
          lon: savedBootAlerts.opts.lon,
          verifyUrl: savedBootAlerts.opts.verifyUrl || "",
          verifyLabel: savedBootAlerts.opts.verifyLabel || "",
          marineVerifyUrl: savedBootAlerts.opts.marineVerifyUrl || ""
        };
      } else if (prevValid.length && inc.hadMalformed) {
        prevValid.forEach(function (p) {
          var replaced = nextList.some(function (n) { return sameAlertIdentity(p, n); });
          if (replaced) return;
          var keep = inc.malformed.some(function (m) { return !m || !m.event || sameAlertIdentity(p, m); });
          if (keep) { nextList.push(p); retainedPrior = true; }
        });
        if (retainedPrior) {
          nextList = normalizeAlertList(nextList, now).valid;
          var prevRetScope = resolveAlertScope(prevSnap.opts, nextList);
          opts = Object.assign({}, opts, {
            failed: true,
            degraded: true,
            current: false,
            asOf: prevSnap.opts.asOf || opts.asOf || "",
            checkedAt: prevSnap.opts.checkedAt || 0,
            scope: prevRetScope,
            zone: prevSnap.opts.zone || opts.zone || "",
            office: prevSnap.opts.office || opts.office || "",
            lat: Number.isFinite(prevSnap.opts.lat) ? prevSnap.opts.lat : opts.lat,
            lon: Number.isFinite(prevSnap.opts.lon) ? prevSnap.opts.lon : opts.lon,
            verifyUrl: prevSnap.opts.verifyUrl || opts.verifyUrl || "",
            verifyLabel: prevSnap.opts.verifyLabel || opts.verifyLabel || "",
            marineVerifyUrl: prevSnap.opts.marineVerifyUrl || opts.marineVerifyUrl || ""
          });
        } else {
          opts.failed = true;
          opts.degraded = true;
          opts.current = false;
        }
      }
    }
    if (inc.hadExpired && !nextList.length) { opts.failed = true; opts.current = false; }
    alertSnapshot = { list:nextList, opts:opts, point:point };
    savedBootAlerts = opts.boot ? alertSnapshot : null;
    refreshAlertsRow();
  }
  function invalidateMovedAlerts() {
    if (bootRows) refreshBootRows();
    var nextPt = alertPoint();
    if (alertSnapshot && alertSnapshot.point !== nextPt) {
      var curLat = null, curLon = null;
      if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget &&
          Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon)) {
        curLat = selectedOverviewTarget.lat;
        curLon = selectedOverviewTarget.lon;
      } else if (typeof map !== "undefined" && map && typeof map.getCenter === "function") {
        var c = map.getCenter();
        if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) { curLat = c.lat; curLon = c.lng; }
      }
      var nextScope = isKnownSaltwaterPoint(curLat, curLon) ? "marine_unverified" : "unknown";
      // Always clear prior point's verifyUrl/coords/office/zone/scope on every move; never leak raw map/GPS/waypoint coords into verify links.
      renderAlertsRow([], {
        failed: true,
        degraded: true,
        asOf: "",
        checkedAt: 0,
        scope: nextScope,
        zone: "",
        office: "",
        lat: null,
        lon: null,
        verifyUrl: "",
        verifyLabel: "",
        marineVerifyUrl: nextScope === "marine_unverified" ? "https://www.weather.gov/marine" : ""
      });
    }
  }
  function refreshAlertsRow() {
    var alertRow = document.getElementById("alertRow"), alertEl = document.getElementById("alertNow");
    if (typeof statewideOverview !== "undefined" && statewideOverview) {
      if (alertRow) alertRow.hidden = true;
      if (alertEl) alertEl.textContent = "";
      return;
    }
    if (!alertSnapshot || !alertRow || !alertEl) return;
    if (alertSnapshot.point !== alertPoint()) { invalidateMovedAlerts(); return; }
    var opts = alertSnapshot.opts, now = Date.now();
    // CAP expiry uses the real clock even while planning a trip.
    var normRes = normalizeAlertList(alertSnapshot.list, now);
    var norm = normRes.valid;
    if (norm.length < alertSnapshot.list.length && !norm.length) { opts.failed = true; opts.current = false; }
    alertSnapshot.list = norm;
    var scope = resolveAlertScope(opts, norm);
    var planned = window.SalishTime && !window.SalishTime.live();
    var checked = opts.checkedAt;
    var offlineNow = typeof navigator !== "undefined" && navigator.onLine === false;
    var unverifiedMarine = scope === "marine_unverified";
    var freshCurrent = !!(opts.current && !opts.degraded && !offlineNow && checked > 0 && checked <= now && now - checked < ALERT_TTL);
    var stale = (freshCurrent && (unverifiedMarine || (planned && !norm.length)))
      ? false
      : !!(opts.failed || opts.degraded || offlineNow || (checked && (checked > now || now - checked >= ALERT_TTL)));
    var label = planned ? (opts.current ? "Current NWS · " : "NWS bulletin · ") : "";
    var message = norm.length ? label + norm.map(function (a) {
      var end = resolveAlertEnd(a).str;
      return a.event + (end ? " until " + pt(end, true) : " until further notice");
    }).join(" · ") : (planned ? "Alerts for the selected time are unknown" : (unverifiedMarine && !stale) ? "Marine coverage unverified" : stale ? "Alerts unavailable" : "");
    if (norm.length && opts.degraded && opts.asOf) message += " (as of " + opts.asOf + ")";
    if (stale) {
      var stamp = checked > 0 && checked <= now ? pt(checked, true) : opts.asOf;
      var checkedPart = stamp && stamp !== "unknown" ? "last checked " + stamp + " PT" : "last check unknown";
      if (scope === "marine") {
        message += " · Marine advisories stale — " + checkedPart;
      } else if (scope === "marine_unverified") {
        message += " · NWS alerts stale (marine coverage unverified) — " + checkedPart;
      } else {
        message += " · NWS alerts stale — " + checkedPart;
      }
    } else if (unverifiedMarine && (norm.length || planned)) {
      message += " · Marine coverage unverified";
    }
    var needVerify = !!(stale || unverifiedMarine || (planned && !norm.length));
    alertRow.hidden = !message;
    alertEl.textContent = message;
    if (needVerify) {
      var verifyHref = resolveAlertVerifyUrl(opts, scope);
      var marineHref = unverifiedMarine ? (isValidNwsUrl(opts.marineVerifyUrl) ? opts.marineVerifyUrl.trim() : "https://www.weather.gov/marine") : "";
      if (alertEl.insertAdjacentHTML) {
        var linkHtml = ' (<a href="' + escAlertHtml(verifyHref) + '" target="_blank" rel="noopener noreferrer">verify NWS</a>' +
          (marineHref && marineHref !== verifyHref ? ' · <a href="' + escAlertHtml(marineHref) + '" target="_blank" rel="noopener noreferrer">NWS marine</a>' : '') + ')';
        alertEl.insertAdjacentHTML("beforeend", linkHtml);
      } else {
        alertEl.textContent = message + (marineHref ? " (verify NWS · NWS marine)" : " (verify NWS)");
      }
    }
  }
  function markFirstPaint() {
    if (window.SalishFirstPaint) return;
    window.SalishFirstPaint = true;
    try { window.dispatchEvent(new Event("salish:firstpaint")); } catch (e) { /* old browser */ }
  }
  function paintBoot(boot) {
    bootData = boot;
    if (typeof statewideOverview !== "undefined" && statewideOverview) {
      bootRows = null;
      if (typeof renderOverviewPrompt === "function") renderOverviewPrompt();
      markFirstPaint();
      return;
    }
    var age = bootAgeMs(boot);
    bootStale = !!(boot && boot.__fromCache) || !Number.isFinite(age) || age < 0 || age > BOOT_MAX_AGE;
    var bootIso = boot && (boot.as_of_iso || boot.as_of_utc || boot.generated_utc);
    var bootMs = bootIso ? parseTs(bootIso) : NaN;
    var stamp = Number.isFinite(bootMs) ? pt(bootMs, true) : (boot && boot.as_of) || "unknown";
    var feed = boot && boot.alerts, bootAlerts = feed && Array.isArray(feed.alerts) ? feed.alerts : [];
    var incomplete = !feed || feed.status !== "ok" || !Array.isArray(feed.alerts) ||
      !!(feed.partial_errors && feed.partial_errors.length) || bootAlerts.some(function (a) { return !a || !a.event || resolveAlertEnd(a).malformed; });
    // The regional opening snapshot is not a zone check for a deep link, overview, or eastern/saved destination.
    var elsewhere = !atBootPoint();
    renderAlertsRow(elsewhere ? [] : bootAlerts, {
      boot: true,
      elsewhere: !!elsewhere,
      failed: !!elsewhere || bootStale || incomplete,
      degraded: bootStale || incomplete,
      asOf: elsewhere ? "" : stamp,
      checkedAt: elsewhere || !Number.isFinite(bootMs) ? 0 : bootMs,
      scope: elsewhere ? "unknown" : "marine",
      office: elsewhere ? "" : "SEW",
      verifyUrl: elsewhere ? "" : "https://www.weather.gov/sew/",
      verifyLabel: elsewhere ? "" : "verify NWS"
    });
    try {
      // Current warnings above remain independent of the viewed prediction time.
      if (typeof predData !== "undefined" && predData) return;
      if (elsewhere || (window.SalishTime && !window.SalishTime.live())) {
        refreshBootRows();
        return;
      }
      bootRows = { tideUntil: 0, slackUntil: 0, stamp: stamp };
      var asOfRow = document.getElementById("bootAsOfRow"), asOfEl = document.getElementById("bootAsOf");
      if (bootStale && asOfRow && asOfEl) {
        asOfRow.hidden = false;
        asOfEl.textContent = "Stale snapshot · " + stamp;
      } else if (asOfRow) asOfRow.hidden = true;
      var tide = boot && boot.tide, slack = boot && boot.slack, moon = boot && boot.moon;
      var tideEl = document.getElementById("tideNow"), slackEl = document.getElementById("slackNow"), moonEl = document.getElementById("moonNow");
      // The row names the station its tide is from. boot.json's is the home water's nearest (fetch_boot.py), whatever NOAA calls it today;
      // until that loads, and while it is stale, the row says only "Tide" (it said "Tide · Seattle" whatever the numbers were).
      var tideLab = document.getElementById("tideLab");
      if (tideLab) tideLab.textContent = tide && tide.status === "ok" && !bootStale && tide.name ? "Tide · " + tide.name : "Tide";
      if (bootStale) { refreshBootRows(); return; }
      var now = Date.now();
      var tideBounds = coverageBoundsFor(tide, boot, "events");
      var nextHigh = null, nextLow = null, tideHole = false, tideHadUpcoming = !!(tide && Array.isArray(tide.upcoming) && tide.upcoming.length);
      if (tide && tide.status === "ok") {
        var tup = Array.isArray(tide.upcoming) ? tide.upcoming : [];
        var lastValidTideT = -Infinity;
        for (var ti = 0; ti < tup.length; ti++) {
          var te = tup[ti];
          var tt = te ? parseTs(te.time_utc, tideBounds) : NaN;
          var ht = te ? strictNum(te.height_ft_mllw) : NaN;
          var validEntry = te && Number.isFinite(tt) && tt >= lastValidTideT && Number.isFinite(ht) && (te.type === "high" || te.type === "low");
          if (!validEntry) {
            if (!nextHigh || !nextLow) tideHole = true;
            break; // Never infer next high/low over a corrupted temporal hole
          }
          lastValidTideT = tt;
          if (tt <= now) continue;
          if (te.type === "high" && !nextHigh) nextHigh = te;
          if (te.type === "low" && !nextLow) nextLow = te;
        }
        if (!tideHadUpcoming && !tideHole) {
          if (tide.next_high) {
            var nhT = parseTs(tide.next_high.time_utc, tideBounds), nhH = strictNum(tide.next_high.height_ft_mllw);
            if (Number.isFinite(nhT) && Number.isFinite(nhH)) { if (nhT > now) nextHigh = tide.next_high; }
            else tideHole = true;
          }
          if (tide.next_low) {
            var nlT = parseTs(tide.next_low.time_utc, tideBounds), nlH = strictNum(tide.next_low.height_ft_mllw);
            if (Number.isFinite(nlT) && Number.isFinite(nlH)) { if (nlT > now) nextLow = tide.next_low; }
            else tideHole = true;
          }
        }
      }
      if (tideEl && tide && tide.status === "ok" && nextHigh && nextLow) {
        tideEl.textContent = "High " + strictNum(nextHigh.height_ft_mllw).toFixed(1) + " ft at " + pt(nextHigh.time_utc) +
          " · Low " + strictNum(nextLow.height_ft_mllw).toFixed(1) + " ft at " + pt(nextLow.time_utc);
        bootRows.tideUntil = Math.min(parseTs(nextHigh.time_utc), parseTs(nextLow.time_utc));
      } else if (tideEl && tide && tide.status === "ok") {
        tideEl.textContent = tideHole ? "Tide unknown" : "Loading…";
      } else if (tideEl) tideEl.textContent = "Tide unknown";
      var slackBounds = coverageBoundsFor(slack, boot, "events");
      var nextSlack = null, slackHole = false, slackHadUpcoming = !!(slack && Array.isArray(slack.upcoming) && slack.upcoming.length);
      if (slack && slack.status === "ok") {
        var sup = Array.isArray(slack.upcoming) ? slack.upcoming : [];
        var lastValidSlackT = -Infinity;
        for (var si = 0; si < sup.length; si++) {
          var se = sup[si];
          var stT = se ? parseTs(se.time_utc, slackBounds) : NaN;
          if (!se || !Number.isFinite(stT) || stT < lastValidSlackT) {
            if (!nextSlack) slackHole = true;
            break; // Never infer next slack over a corrupted temporal hole
          }
          lastValidSlackT = stT;
          if (stT > now && !nextSlack) { nextSlack = se; break; }
        }
        if (!slackHadUpcoming && !slackHole && slack.time_utc != null) {
          var sfbT = parseTs(slack.time_utc, slackBounds);
          if (Number.isFinite(sfbT)) { if (sfbT > now) nextSlack = slack; }
          else slackHole = true;
        }
      }
      if (slackEl && slack && slack.status === "ok" && nextSlack) {
        slackEl.textContent = (nextSlack.spot || nextSlack.station_name || nextSlack.station_id) + ": " + pt(nextSlack.time_utc, true) +
          (nextSlack.label ? " (" + nextSlack.label + ")" : "");
        bootRows.slackUntil = parseTs(nextSlack.time_utc);
      } else if (slackEl && slack && slack.status === "ok") {
        slackEl.textContent = slackHole ? "Slack unknown" : "Loading…";
      } else if (slackEl) slackEl.textContent = "Slack unknown";
      if (window.SalishPredictionsFailed) refreshBootRows();
      if (moonEl && moon && moon.status === "ok") {
        moonEl.textContent = moon.phase + (moon.illumination_pct != null ? " · " + moon.illumination_pct + "% illuminated" : "");
      }
    } catch (e) {
      if (typeof console !== "undefined" && console && console.warn) console.warn(e);
    } finally {
      markFirstPaint();
    }
  }
  // Only the opening point can use the regional snapshot. Track the two
  // temporary rows independently until station predictions take ownership.
  var bootRows = null;
  function atBootPoint() {
    if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget) return false;
    return typeof map === "undefined" || !map || (!activeCardRef && (!opening || opening.source === "none") &&
      kmBetween(waterPoint(), {lat:47.80,lon:-122.46}) <= 0.05);
  }
  function refreshBootRows() {
    if ((typeof predData !== "undefined" && predData) ||
        (typeof statewideOverview !== "undefined" && statewideOverview)) { bootRows = null; return; }
    var target = typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget;
    var ref = typeof activeCardRef !== "undefined" && activeCardRef;
    var inland = (target && target.is_marine !== true) || (ref && ref.kind === "water");
    var failed = !!window.SalishPredictionsFailed;
    var live = !window.SalishTime || window.SalishTime.live();
    var row = document.getElementById("bootAsOfRow"), asOf = document.getElementById("bootAsOf");
    if (inland && !bootRows) { if (row) row.hidden = true; return; }
    if (bootRows && (!live || !atBootPoint() || inland)) bootRows = null;
    var now = Date.now(), age = bootRows ? bootAgeMs(bootData) : Infinity;
    var local = bootRows && !bootStale && age >= 0 && age <= BOOT_MAX_AGE;
    var tide = local && bootRows.tideUntil > now, slack = local && bootRows.slackUntil > now;
    if (!failed && local && (!bootRows.tideUntil || tide) && (!bootRows.slackUntil || slack)) return;
    var msg = failed ? "Unavailable right now — check NOAA CO-OPS" : live ? "Loading live NOAA predictions…" : "Loading predictions for the selected time…";
    var t = document.getElementById("tideNow"), s = document.getElementById("slackNow"), lab = document.getElementById("tideLab");
    if (!tide) { if (t) t.textContent = inland ? "Not applicable (freshwater)" : msg; if (lab) lab.textContent = "Tide"; }
    if (!slack && s) s.textContent = inland ? "Not applicable" : msg;
    if (row && asOf && failed && !inland) {
      row.hidden = false;
      asOf.textContent = (navigator.onLine === false ? "Offline — live NOAA predictions unavailable" : "Live NOAA predictions unavailable") +
        (tide || slack ? " · Snapshot " + bootRows.stamp + " PT" : "");
    } else if (row && !bootRows) row.hidden = true;
  }
  function valueAt(series, t, bounds) {
    if (!Array.isArray(series) || !Number.isFinite(t)) return null;
    for (var i = 1; i < series.length; i++) {
      var pa = series[i - 1], pb = series[i];
      if (!pa || !pb) continue;
      var a = parseTs(pa[0], bounds), b = parseTs(pb[0], bounds);
      var va = pa[1], vb = pb[1];
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || typeof va !== "number" || !Number.isFinite(va) || typeof vb !== "number" || !Number.isFinite(vb)) continue;
      if (t >= a && t <= b) return va + (vb - va) * (t - a) / (b - a);
    }
    return null;
  }
  // Past the 36 h NOAA series, draw the curve from NOAA's event times instead:
  // half-cosine between consecutive extremes/slacks (values: slack 0, flood +,
  // ebb -, tide heights). Only the event times and values are NOAA's; the shape
  // between them is approximate and the chart says so.
  function covers(series, t0, t1, bounds) {
    if (!Array.isArray(series) || series.length < 2 || !Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) return false;
    if (t0 === t1) return valueAt(series, t0, bounds) != null;
    var segStart = NaN, segEnd = NaN;
    for (var i = 1; i < series.length; i++) {
      var pa = series[i - 1], pb = series[i];
      var a = pa ? parseTs(pa[0], bounds) : NaN, b = pb ? parseTs(pb[0], bounds) : NaN;
      var ok = !!(pa && pb && Number.isFinite(a) && Number.isFinite(b) && b > a &&
        typeof pa[1] === "number" && Number.isFinite(pa[1]) && typeof pb[1] === "number" && Number.isFinite(pb[1]));
      if (!ok) {
        segStart = NaN; segEnd = NaN;
        continue;
      }
      if (!Number.isFinite(segStart) || a !== segEnd) segStart = a;
      segEnd = b;
      if (segStart <= t0 && segEnd >= t1) return true;
    }
    return false;
  }
  function cosSeries(pts, t0, t1) {
    var out = [];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if (!a || !b || !Number.isFinite(a[0]) || !Number.isFinite(b[0]) || b[0] <= a[0] || typeof a[1] !== "number" || !Number.isFinite(a[1]) || typeof b[1] !== "number" || !Number.isFinite(b[1])) {
        if (out.length && out[out.length - 1] !== null) out.push(null); // preserve temporal hole boundary
        continue;
      }
      if (b[0] < t0 - 2 * HOUR || a[0] > t1 + 2 * HOUR) continue;
      for (var t = Math.ceil(a[0] / (30 * 60000)) * 30 * 60000; t < b[0]; t += 30 * 60000) {
        var f = (t - a[0]) / (b[0] - a[0]);
        out.push([new Date(t).toISOString(), +(a[1] + (b[1] - a[1]) * (1 - Math.cos(Math.PI * f)) / 2).toFixed(2)]);
      }
    }
    return out;
  }
  function currentFromEvents(events, t0, t1, bounds) {
    return cosSeries((events || []).map(function (e) {
      var t = e ? parseTs(e.time_utc, bounds) : NaN;
      var v = !e ? NaN : e.type === "slack" ? 0 : (typeof e.speed_kt === "number" && Number.isFinite(e.speed_kt) ? (e.type === "ebb" ? -e.speed_kt : e.type === "flood" ? e.speed_kt : NaN) : NaN);
      return [t, v];
    }), t0, t1);
  }
  function tideFromEvents(events, t0, t1, bounds) {
    return cosSeries((events || []).map(function (e) {
      var t = e ? parseTs(e.time_utc, bounds) : NaN;
      var v = e && typeof e.height_ft_mllw === "number" && Number.isFinite(e.height_ft_mllw) ? e.height_ft_mllw : NaN;
      return [t, v];
    }), t0, t1);
  }
  // Scan an ordered event list around `now` without bridging temporal holes.
  // If any corrupted/out-of-bounds/out-of-order event sits in the active interval containing `now`
  // (or before the first valid future event when no prior valid event exists), `holeAtNow` is true
  // and `prev`/`next`/`nextSlack`/`nextPeak` remain null (unknown). Forward search stops at the first hole.
  function scanEvents(events, now, bounds, opts) {
    var list = Array.isArray(events) ? events : [], inclusiveNext = !!(opts && opts.inclusiveNext);
    var times = new Array(list.length), valid = new Array(list.length);
    var lastValidT = -Infinity, validCount = 0, invalidCount = 0;
    var prevIdx = -1, nextIdx = -1, minT = Infinity, maxT = -Infinity;
    for (var i = 0; i < list.length; i++) {
      var e = list[i], t = e ? parseTs(e.time_utc, bounds) : NaN;
      var ok = Number.isFinite(t) && t >= lastValidT;
      times[i] = ok ? t : NaN;
      valid[i] = ok;
      if (ok) {
        validCount++;
        lastValidT = t;
        if (t < minT) minT = t;
        if (t > maxT) maxT = t;
        if (inclusiveNext ? t < now : t <= now) prevIdx = i;
        else if (nextIdx < 0) nextIdx = i;
      } else {
        invalidCount++;
      }
    }
    var holeAtNow = false;
    if (validCount === 0 && invalidCount > 0) {
      holeAtNow = true;
    } else if (prevIdx >= 0 && nextIdx >= 0) {
      for (var j = prevIdx + 1; j < nextIdx; j++) { if (!valid[j]) { holeAtNow = true; break; } }
    } else if (prevIdx < 0 && nextIdx >= 0) {
      for (var k = 0; k < nextIdx; k++) { if (!valid[k]) { holeAtNow = true; break; } }
    } else if (prevIdx >= 0 && nextIdx < 0) {
      for (var m = prevIdx + 1; m < list.length; m++) { if (!valid[m]) { holeAtNow = true; break; } }
    }
    var prev = null, next = null, nextSlack = null, nextPeak = null;
    if (!holeAtNow) {
      if (prevIdx >= 0) prev = list[prevIdx];
      if (nextIdx >= 0) {
        next = list[nextIdx];
        for (var f = nextIdx; f < list.length; f++) {
          if (!valid[f]) break; // Do not infer next slack or peak across a temporal hole
          var fe = list[f];
          if (!nextSlack && fe.type === "slack") nextSlack = fe;
          if (!nextPeak && fe.type !== "slack") nextPeak = fe;
        }
      }
    }
    return {
      times: times, valid: valid, validCount: validCount, invalidCount: invalidCount,
      minT: minT, maxT: maxT, holeAtNow: holeAtNow,
      prev: prev, next: next, nextSlack: nextSlack, nextPeak: nextPeak
    };
  }
  // Does this station's event list span the moment? (14 days are loaded.)
  function inRange(events, now, series, eventBounds, seriesBounds) {
    if (covers(series, now, now, seriesBounds)) return true;
    var sc = scanEvents(events, now, eventBounds);
    return sc.validCount > 0 && sc.minT <= now && sc.maxT >= now;
  }
  var APPROX = '<p class="approx">Times and peaks are NOAA predictions; the shape between NOAA times is approximate.</p>';
  function window24(series, t0, t1, bounds) {
    return (series || []).filter(Boolean).map(function (p) { return [parseTs(p[0], bounds), p[1]]; })
      .filter(function (p) { return Number.isFinite(p[0]) && typeof p[1] === "number" && Number.isFinite(p[1]) && p[0] >= t0 - HOUR && p[0] <= t1 + HOUR; });
  }
  function hourTicks(x, t0, t1, yy) {
    var out = "";
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) out += '<text x="' + x(h).toFixed(1) + '" y="' + yy + '" class="tick">' + hourLabel(h) + "</text>";
    return out;
  }

  // ---- charts (plain SVG) ----
  // SVG user units match the real panel inner width 1:1 so 12 px SVG text renders at
  // exactly 12 px on screen (no viewBox bloat on wide monitors), and every label checks
  // curve, dot, now-line and sibling-box clearance before placing.
  function textW(s, fs) { return Math.ceil(String(s).length * (fs || 12) * 0.68 + 8); }
  function chartWidthFor(kind) {
    if (kind === "sheet") {
      var tc = document.getElementById("tideChart");
      var liveS = tc && tc.clientWidth > 140 ? tc.clientWidth : (sheet && sheet.clientWidth > 140 ? sheet.clientWidth - 32 : drawerPx() - 36);
      return Math.floor(Math.max(240, Math.min(720, liveS - 10)));
    }
    var cb = card && !card.hidden ? card.querySelector(".body") : null;
    var liveC = cb && cb.clientWidth > 140 ? cb.clientWidth : (phone()
      ? Math.min(560, window.innerWidth) - 32
      : ((card && !card.hidden && card.clientWidth > 140 ? card.clientWidth : activeCardW()) - 32));
    return Math.floor(Math.max(240, Math.min(720, liveC - 10)));
  }
  function placer(W, X0) {
    var boxes = [];
    X0 = X0 || 0;
    function free(b) { for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t) return false; } return true; }
    var put = function (x, y, s, anc, fs) {
      var w = textW(s, fs), h = (fs || 12) + 4, a = anc === "end" ? x - w : anc === "start" ? x : x - w / 2;
      if (a < X0) { a = X0; anc = "start"; x = X0; } else if (a + w > W) { a = W - w; anc = "end"; x = W; }
      var b = { l: a, r: a + w, t: y - h + 3, b: y + 3 };
      if (!free(b)) return null;
      boxes.push(b);
      return { x: x, anc: anc };
    };
    // Reserve a whole box (multi-line labels); false if it would overlap.
    put.box = function (l, r, t, b) { var bx = { l: l, r: r, t: t, b: b }; if (!free(bx)) return false; boxes.push(bx); return true; };
    return put;
  }
  // Slack windows: the weak-current window the feed gives each NOAA slack (win_start_utc / win_end_utc,
  // scripts/slack_window.py from NOAA Table 4 "Duration of slack", 0.5 kt column). A slack without one gets
  // no band and is never "slack now" (fail closed). Two slacks whose in-between peak stays under 0.5 kt (NOAA
  // event speed and the 30-min series) merge into one "long slack" window: the current never really gets going.
  var WEAK_KT = 0.5;
  function slackWin(e, bounds) {
    var a = parseTs(e && e.win_start_utc, bounds), b = parseTs(e && e.win_end_utc, bounds);
    return Number.isFinite(a) && Number.isFinite(b) && a <= b ? { a: a, b: b } : null;
  }
  function inSlackWin(e, t, bounds) { var w = slackWin(e, bounds); return !!w && Number.isFinite(t) && t >= w.a && t <= w.b; }
  function slackWindows(events, series, from, to, bounds) {
    var list = Array.isArray(events) ? events : [], out = [], cur = null;
    for (var i = 0; i < list.length; i++) {
      var e = list[i], t = e ? parseTs(e.time_utc, bounds) : NaN;
      if (!e || !Number.isFinite(t)) {
        if (cur) out.push(cur);
        cur = null; // never merge slacks across a corrupted event
        continue;
      }
      if (e.type !== "slack") continue;
      var sw = slackWin(e, bounds);
      if (t < from - 30 * HOUR || t > to + 30 * HOUR) { if (cur) out.push(cur); cur = null; continue; }
      if (!sw) { if (cur) out.push(cur); cur = null; continue; }
      if (cur) {
        var a = parseTs(cur.last.time_utc, bounds), pk = null, corruptBetween = false;
        for (var j = cur.lastIdx + 1; j < i; j++) {
          var ej = list[j], te = ej ? parseTs(ej.time_utc, bounds) : NaN;
          if (!ej || !Number.isFinite(te) || (ej.type !== "slack" && (typeof ej.speed_kt !== "number" || !Number.isFinite(ej.speed_kt)))) {
            corruptBetween = true;
            break;
          }
          if (ej.type !== "slack" && te > a && te < t && (!pk || ej.speed_kt > pk.kt)) pk = { kt: ej.speed_kt, type: ej.type, t: te };
        }
        if (!corruptBetween) {
          (series || []).forEach(function (p) {
            if (!p) return;
            var tp = parseTs(p[0], bounds);
            if (Number.isFinite(tp) && typeof p[1] === "number" && Number.isFinite(p[1]) && tp > a && tp < t && (!pk || Math.abs(p[1]) > pk.kt)) {
              pk = { kt: Math.abs(p[1]), type: p[1] < 0 ? "ebb" : "flood", t: tp };
            }
          });
        }
        if (!corruptBetween && pk && pk.kt < WEAK_KT) { cur.b = sw.b; cur.last = e; cur.lastIdx = i; cur.n++; if (!cur.peak || pk.kt > cur.peak.kt) cur.peak = pk; continue; }
        out.push(cur);
      }
      cur = { a: sw.a, b: sw.b, first: e, last: e, lastIdx: i, n: 1, peak: null };
    }
    if (cur) out.push(cur);
    return out.map(function (w) { w.long = w.n > 1; return w; }).filter(function (w) { return w.b >= from && w.a <= to; });
  }
  // ---- mixed tides: Washington gets two highs and two lows a tidal day (~24.8 h), unequal
  // in height. Each NOAA extreme is tagged against its same-type neighbours (about 12.4 h
  // away): HH higher high, LH lower high, HL higher low, LL lower low; a lone high or low
  // in its tidal day stays H or L.
  var TIDE_WORD = { HH: "higher high", LH: "lower high", HL: "higher low", LL: "lower low", H: "high", L: "low" };
  var tagCache = typeof WeakMap === "function" ? new WeakMap() : null;
  function tideTags(events) {
    if (tagCache && tagCache.has(events)) return tagCache.get(events);
    var out = {};
    ["high", "low"].forEach(function (type) {
      var ev = (events || []).filter(function (e) { return e && e.type === type; }).map(function (e) {
        var t = parseTs(e.time_utc), h = e.height_ft_mllw;
        return Number.isFinite(t) && typeof h === "number" && Number.isFinite(h) ? { e: e, t: t, h: h } : null;
      });
      ev.forEach(function (c, i) {
        if (!c) return;
        var nb = [ev[i - 1], ev[i + 1]].filter(function (n) { return n && Math.abs(n.t - c.t) < 16 * HOUR; }), up;
        if (!nb.length) { out[c.e.time_utc] = type === "high" ? "H" : "L"; return; }
        if (nb.every(function (n) { return c.h > n.h; })) up = true;
        else if (nb.every(function (n) { return c.h <= n.h; })) up = false;
        else { var near = nb.sort(function (a, b) { return Math.abs(a.t - c.t) - Math.abs(b.t - c.t); })[0]; up = c.h > near.h; }
        out[c.e.time_utc] = type === "high" ? (up ? "HH" : "LH") : (up ? "HL" : "LL");
      });
    });
    if (tagCache) tagCache.set(events, out);
    return out;
  }
  function tideTag(events, e) { return tideTags(events)[e.time_utc] || (e.type === "high" ? "H" : "L"); }
  // Tap-to-open key for the HH/LH/HL/LL tags (spot card and Seattle tide).
  var TIDE_KEY = '<details class="tkey"><summary>HH · LH · HL · LL?</summary><p>Mixed tides often have two unequal highs and lows per lunar day. ' +
    "<b>HH</b> higher high · <b>LH</b> lower high · <b>HL</b> higher low · <b>LL</b> lower low (H or L when a day has only one). " +
    "Zero feet is the MLLW height reference. A high or low marks a height turn. Slack water means little or no horizontal flow and may happen at another time.</p><p>For fishing, plan 30 minutes either side of the local predicted slack. The current may stay weak for more or less time.</p>" +
    "</details>";
  // Nearest NOAA tide station to a current station (the overlay and the slack-vs-tide line).
  var stationLookup, placeArea = null;
  function waterPoint() {
    if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget && Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon)) {
      return { lat: selectedOverviewTarget.lat, lon: selectedOverviewTarget.lon, kind: selectedOverviewTarget.is_marine ? "place" : "water", marine_area: null };
    }
    var p = activeCardRef && cardLngLat || map.getCenter();
    return {lat:p.lat, lon:p.lng, kind:activeCardRef && activeCardRef.kind, marine_area:placeArea};
  }
  function stationPair(point) {
    return stationLookup ? stationLookup(point) : {current:null, tide:null};
  }
  function nearestTide(lat, lon) {
    var near = stationPair({lat:lat,lon:lon}).tide;
    return near && near.st;
  }

  // ---- the spot card / sheet chart: a fisherman's TIDE chart ----
  // Tide height in ft above MLLW at the nearest NOAA tide station, a labelled ft axis and
  // a thin 0 ft (MLLW) line. Dots only at the peaks and valleys: the tide turns and stands
  // there, each tagged HH/LH/HL/LL + height + time. The swing in ft sits mid-segment between turns.
  // A tide turn is an instant: NOAA CO-OPS publishes the time and height of each high and low and
  // no window around it (AO-029.1 §3). On a small exchange the water stands for hours; on a big one
  // it turns in minutes, so no fixed band is drawn or printed anywhere. turns()/nextTurn() are the
  // one definition of a tide turn every reader uses (chart, station card, the answer line).
  // Horizontal slack is a different event at a different time: where a NOAA current station sits
  // within PAIR_KM of the tide station, its slack instants are marked "Current slack (station)".
  var PAIR_KM = 25;
  function turns(tide, from, to) {
    var bounds = coverageBoundsFor(tide, predData, "events");
    return ((tide && tide.events) || []).filter(function (e) {
      var t = e ? parseTs(e.time_utc, bounds) : NaN;
      return e && (e.type === "high" || e.type === "low") && Number.isFinite(t) && typeof e.height_ft_mllw === "number" && Number.isFinite(e.height_ft_mllw) && t >= from && t <= to;
    });
  }
  // The next NOAA high or low at or after now (exact instant), keeping corrupted intervals unknown.
  function nextTurn(tide, now) {
    if (!tide || !Array.isArray(tide.events)) return null;
    var bounds = coverageBoundsFor(tide, predData, "events");
    var hl = tide.events.filter(function (e) { return !e || e.type === "high" || e.type === "low"; });
    var sc = scanEvents(hl, now, bounds, { inclusiveNext: true });
    if (sc.holeAtNow || !sc.next) return null;
    return typeof sc.next.height_ft_mllw === "number" && Number.isFinite(sc.next.height_ft_mllw) ? sc.next : null;
  }
  function kmBetween(a, b) {
    var r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // The current station paired to a tide station for the chart's slack marker, or null past PAIR_KM.
  function pairedCurrent(tide, st) {
    if (!tide || !st || st.status !== "ok" || tide.lat == null || st.lat == null) return null;
    return kmBetween(tide, st) <= PAIR_KM ? st : null;
  }
  function tideHeroChart(tide, now, name, targetW, curSt) {
    if (isFeedGeneratedInvalid(predData) || isFeedGeneratedInvalid(tide)) return "";
    var W = Math.round(Math.max(240, Math.min(720, targetW || chartWidthFor("card"))));
    var H = 296, L = 52, R = 12, T = 26, B = 64;
    var evBounds = coverageBoundsFor(tide, predData, "events"), serBounds = coverageBoundsFor(tide, predData, "series");
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, series = tide.series_ft || [], approx = !covers(series, t0, t1, serBounds);
    if (approx) series = tideFromEvents(tide.events, t0, t1, evBounds);
    var activeBounds = approx ? evBounds : serBounds;
    var pts = window24(series, t0, t1, activeBounds).filter(function (p) { return p[0] > t0 && p[0] < t1; });
    var v0 = valueAt(series, t0, activeBounds), v1 = valueAt(series, t1, activeBounds);
    if (v0 != null) pts.unshift([t0, v0]);
    if (v1 != null) pts.push([t1, v1]);
    if (pts.length < 3) return "";
    var pb = H - B, vs = pts.map(function (p) { return p[1]; });
    var lo = Math.min(0, Math.min.apply(null, vs)), hi = Math.max.apply(null, vs);
    if (hi - lo < 4) hi = lo + 4;
    var tT = T + 38, tB = pb - 40;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return tB - (v - lo) / (hi - lo) * (tB - tT); };
    var xy = pts.map(function (p) { return [x(p[0]), y(p[1])]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    // Does the curve pass through a padded text box? (labels never sit on the curve)
    function onCurve(l, r, tp, bt) {
      for (var i = 1; i < xy.length; i++) {
        var a = xy[i - 1], b = xy[i];
        if (b[0] < l - 3 || a[0] > r + 3) continue;
        for (var k = 0; k <= 6; k++) {
          var px = a[0] + (b[0] - a[0]) * k / 6, py = a[1] + (b[1] - a[1]) * k / 6;
          if (px >= l - 3 && px <= r + 3 && py >= tp - 3 && py <= bt + 3) return true;
        }
      }
      return false;
    }
    var put = placer(W - R, L + 2), txt = "", grid = "", leaders = "", dots = "", bands = "", rowTop = 18, rowTick = H - 10;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "VIEWING" : "NOW";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="chalk-cyan-tx nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    // ft axis: 0, 4, 8, 12 ft (2 ft steps on small ranges); 0 ft = MLLW
    var step = hi - lo >= 9 ? 4 : 2;
    for (var v = Math.ceil(lo / step) * step; v <= hi + 0.01; v += step) {
      var gy = y(v).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="' + (v === 0 ? "chalk-leader mllw" : "grid") + '"/>';
      txt += '<text x="' + (L - 6) + '" y="' + (+gy + 4).toFixed(1) + '" class="chalk-unit yax">' + v + " ft</text>";
    }
    if (lo <= 0 && hi >= 0) {
      txt += '<text x="' + (W - R) + '" y="' + (y(0) - 4).toFixed(1) + '" class="chalk-cyan-tx datumlab">MLLW</text>';
    }
    // NOAA highs and lows (exact instants; no band around them).
    var tv = turns(tide, t0 - 10 * HOUR, t1 + 10 * HOUR);
    // Paired NOAA current station: its slack instants as thin dashed verticals, named once.
    var solar = window.SalishSlack;
    var light = solar && solar.daylight(tide,t0,t1);
    var daylightLayer = light ? solar.backdrop(light,t0,t1,L,W-R,T,pb) : "";
    var curName = curSt ? (curSt.spot || curSt.station_name || "") : "", curBounds = coverageBoundsFor(curSt, predData, "events");
    var curSl = !curSt ? [] : (curSt.events || []).filter(function (e) {
      var t = e ? parseTs(e.time_utc, curBounds) : NaN; return e && e.type === "slack" && Number.isFinite(t) && t > t0 + 5 * 60000 && t < t1 - 5 * 60000;
    });
    curSl.forEach(function (e) {
      var sx = x(parseTs(e.time_utc, curBounds)).toFixed(1);
      bands += '<line x1="' + sx + '" x2="' + sx + '" y1="' + T + '" y2="' + pb + '" class="curslack"/>';
    });
    // Reserve turn dots + now dot + MLLW label before placing turn labels so text never covers dots.
    if (lo <= 0 && hi >= 0) put.box(W - R - 48, W - R, y(0) - 18, y(0) + 2);
    var visTurns = tv.filter(function (e) { var t = parseTs(e.time_utc); return Number.isFinite(t) && t >= t0 + 10 * 60000 && t <= t1 - 10 * 60000; });
    if (nv != null) put.box(nx - 8, nx + 8, y(nv) - 8, y(nv) + 8);
    visTurns.forEach(function (e) {
      var cx = x(parseTs(e.time_utc)), cy = y(e.height_ft_mllw);
      put.box(cx - 7, cx + 7, cy - 7, cy + 7);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="turndot"/>';
    });
    // Dots + dashed 4-3 chalk leaders + 2-line tabular tags ("HH 12.3 ft" / "5:13 AM"), strictly clear of curve & siblings.
    visTurns.forEach(function (e) {
      var cx = x(parseTs(e.time_utc)), cy = y(e.height_ft_mllw), up = e.type === "high";
      var l1 = tideTag(tide.events, e) + " " + e.height_ft_mllw.toFixed(1) + " ft", l2 = short(e.time_utc), w = Math.max(textW(l1), textW(l2));
      var aboveY1 = Math.max(T + 14, cy - 26), belowY1 = Math.min(pb - 21, cy + 20);
      var ySlots = up ? [aboveY1, belowY1] : [belowY1, aboveY1];
      var xTries = [cx - w / 2, cx + 10, cx - 10 - w, nx + 8, nx - 8 - w];
      var placed = false;
      for (var yi = 0; yi < ySlots.length && !placed; yi++) {
        var y1 = ySlots[yi], y2 = y1 + 15;
        if (y1 - 12 < T + 1 || y2 + 3 > pb - 2) continue;
        for (var k = 0; k < xTries.length; k++) {
          var l = Math.min(Math.max(xTries[k], L + 4), W - R - w), r = l + w, tp = y1 - 12, bt = y2 + 3;
          if (nx > l - 4 && nx < r + 4) continue;
          if (onCurve(l, r, tp, bt) || !put.box(l - 3, r + 3, tp - 2, bt + 2)) continue;
          var lx = l + w / 2, ly = y1 < cy ? y2 + 3 : y1 - 12;
          leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (y1 < cy ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
          txt += '<text x="' + lx.toFixed(1) + '" y="' + y1.toFixed(1) + '" class="chalk-label turnlab">' + esc(l1) + "</text>" +
            '<text x="' + lx.toFixed(1) + '" y="' + y2.toFixed(1) + '" class="chalk-unit turntime">' + esc(l2) + "</text>";
          placed = true;
          break;
        }
      }
    });
    // Name the paired current station at its next slack only where the NOAA high/low tags left room
    // (they always win the space); the legend names it either way.
    var nextSl = curSl.filter(function (e) { return parseTs(e.time_utc, curBounds) >= now; })[0] || curSl[0];
    if (nextSl) {
      var slTx = "Current slack (" + curName + ")", slX = x(parseTs(nextSl.time_utc, curBounds)), pc = put(slX + 4, T + 12, slTx, "start");
      if (pc) txt += '<text x="' + pc.x.toFixed(1) + '" y="' + (T + 12) + '" class="chalk-unit curslacklab" style="text-anchor:' + pc.anc + '">' + esc(slTx) + "</text>";
    }
    // Swing in ft between consecutive turns: dedicated band below pb, exact same 12 px tabular font, never overlapping.
    var all = exchanges(tide.events), rowSw = [pb + 18, pb + 36];
    for (var i = 1; i < tv.length; i++) {
      var a = tv[i - 1], b = tv[i], ta = parseTs(a.time_utc), tb = parseTs(b.time_utc), tm = (ta + tb) / 2;
      if (tm < t0 + 30 * 60000 || tm > t1 - 30 * 60000) continue;
      var ft = Math.abs(b.height_ft_mllw - a.height_ft_mllw), rise = b.height_ft_mllw > a.height_ft_mllw;
      var kind = swingKind({ ft: ft }, all, now), sw = (rise ? "↑ " : "↓ ") + ft.toFixed(1) + " ft";
      var swW = textW(sw), mx = Math.min(Math.max(x(tm), L + swW / 2 + 2), W - R - swW / 2 - 2);
      for (var q = 0; q < rowSw.length; q++) {
        var ps = put(mx, rowSw[q], sw + "  ", "middle");
        if (!ps) continue;
        txt += '<text x="' + ps.x.toFixed(1) + '" y="' + rowSw[q] + '" class="chalk-unit swlab' + (kind ? " " + kind : "") + '" style="text-anchor:' + ps.anc + '">' + esc(sw) + "</text>";
        break;
      }
    }
    grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + pb + '" y2="' + pb + '" class="axisline"/>';
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="chalk-unit tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var head = '<p class="chart-h"><b>Tide · ft MLLW</b><span class="tk">' + esc(name) + "</span></p>";
    var legend = '<p class="tlegend' + (curSl.length ? " has-slack" : "") + '">' + (curSl.length ? '<i aria-hidden="true"></i>' : "") + "<span>" +
      (curSl.length ? "Current slack (" + esc(curName) + ") · " : "") + "Dots = NOAA high / low · ↑↓ swing (<b class=\"lg-s\">small</b> · <b class=\"lg-b\">big</b>).</span></p>";
    if (light) legend = '<p class="sun-key">' + esc(light.label) + '</p>' + legend;
    // Keep the turns distinct when their angling intervals touch.
    var joined = solar ? solar.groups(curSl).filter(function(g){return g.turns.length>1;}) : [];
    joined.forEach(function (g) {
      legend += '<p class="long-plan">Overlapping fishing windows · ' + esc(pt(g.start,true)) +
        ' – ' + esc(pt(g.end,true)) + '. Check the current between turns.</p>';
    });
    // Separate controls keep time selection accessible outside the SVG image.
    if (curSl.length) legend += '<div class="slack-picks" role="group" aria-label="View predicted slack times at ' + esc(curName) + '">' +
      curSl.map(function (ev) {
        var ms = parseTs(ev.time_utc, curBounds);
        var sw = slackWin(ev, curBounds);
        var span = sw ? " · Estimated weak current " + pt(sw.a, true) + " to " + pt(sw.b, true) : "";
        var fishing = solar && solar.fishingWindow(ev);
        var dayFlag = light ? (light.contains(ms) ? "Daylight" : "Night") : "";
        var hint = fishing ? "Fish " + pt(fishing[0],true) + " – " + pt(fishing[1],true) : "";
        return '<button type="button" data-view-slack="' + ms + '"' + (dayFlag ? ' data-sun="' + dayFlag + '"' : "") +
          '>Slack ' + esc(pt(ms,true)) + (dayFlag ? ' · ' + dayFlag : '') +
          (hint ? '<small>' + esc(hint) + '</small>' : '') + (span ? '<small>' + esc(span.slice(3)) + '</small>' : '') + '</button>';
      }).join("") + "</div>";
    // Soft cyan colored-pencil water wash + diagonal pencil-grain hatch beneath the tide height curve (§25.10)
    var area = line + "L" + xy[xy.length - 1][0].toFixed(1) + " " + pb + "L" + xy[0][0].toFixed(1) + " " + pb + "Z";
    var defs = '<defs><pattern id="st-pt-water" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">' +
      '<line x1="0" y1="0" x2="0" y2="8" class="pencil-hatch-cyan"/></pattern></defs>';
    return head + '<svg class="chart tchart st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(name) + ' tide height in feet above MLLW for the next 24 hours, with each NOAA high and low marked' + (curSl.length ? " and current slack at " + esc(curName) : "") + '">' +
      defs + '<rect x="0.5" y="0.5" width="' + (W - 1) + '" height="' + (H - 1) + '" rx="8" class="bb-bg"/>' + daylightLayer +
      '<path d="' + area + '" class="pencil-water"/><path d="' + area + '" fill="url(#st-pt-water)" opacity="0.55"/>' +
      bands + grid + leaders + '<path d="' + line + '" class="chalk-ink curve tide"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + pb + '" class="chalk-leader nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="4.5" class="nowdot"/>' : "") + txt + "</svg>" + legend + (approx ? APPROX : "");
  }
  // ---- station card chart: separate FLOOD / EBB current velocity curve (kt) ----
  // DESIGN.md §25.2 & §25.7: drawer shows tide height (1.75 px chalk curve); station card shows
  // current velocity (1.5 px cyan curve over a dashed 0.0 kt slack baseline). Never the same chart twice.
  function currentHeroChart(st, now, targetW) {
    if (isFeedGeneratedInvalid(predData) || isFeedGeneratedInvalid(st)) return "";
    var W = Math.round(Math.max(240, Math.min(720, targetW || chartWidthFor("card"))));
    var H = 296, L = 54, R = 12, T = 26, B = 34;
    var evBounds = coverageBoundsFor(st, predData, "events"), serBounds = coverageBoundsFor(st, predData, "series");
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, series = st.series_kt || [], approx = !covers(series, t0, t1, serBounds);
    if (approx) series = currentFromEvents(st.events, t0, t1, evBounds);
    var activeBounds = approx ? evBounds : serBounds;
    var pts = window24(series, t0, t1, activeBounds).filter(function (p) { return p[0] > t0 && p[0] < t1; });
    var v0 = valueAt(series, t0, activeBounds), v1 = valueAt(series, t1, activeBounds);
    if (v0 != null) pts.unshift([t0, v0]);
    if (v1 != null) pts.push([t1, v1]);
    if (pts.length < 3) return "";
    var pb = H - B, plotT = T + 18, plotB = pb - 16, mid = (plotT + plotB) / 2, hh = (plotB - plotT) / 2 - 14;
    var maxAbs = Math.max(0.6, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
    var step = maxAbs >= 3 ? 2 : maxAbs >= 1.5 ? 1 : 0.5;
    var maxKt = Math.max(step, Math.ceil(maxAbs / step) * step);
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return mid - (v / maxKt) * hh; };
    var xy = pts.map(function (p) { return [x(p[0]), y(p[1])]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    function onCurve(l, r, tp, bt) {
      for (var i = 1; i < xy.length; i++) {
        var a = xy[i - 1], b = xy[i];
        if (b[0] < l || a[0] > r) continue;
        for (var k = 0; k <= 4; k++) { var px = a[0] + (b[0] - a[0]) * k / 4, py = a[1] + (b[1] - a[1]) * k / 4; if (px >= l && px <= r && py >= tp - 2 && py <= bt + 2) return true; }
      }
      return false;
    }
    var put = placer(W - 6, L), txt = "", grid = "", leaders = "", dots = "", bands = "", rowTop = 18, rowTick = H - 10;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "VIEWING" : "NOW";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="chalk-cyan-tx nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    // Knot grid lines (symmetric around dashed 0.0 kt slack baseline)
    var vals = [maxKt, 0, -maxKt];
    if (maxKt / step >= 2) vals = [maxKt, maxKt / 2, 0, -maxKt / 2, -maxKt];
    vals.forEach(function (v) {
      var gy = y(v).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="' + (v === 0 ? "chalk-leader zero" : "grid") + '"/>';
      var lbl = v === 0 ? "0.0 kt" : (v > 0 ? "+" : "") + (Math.round(v) === v ? v : v.toFixed(1)) + " kt";
      txt += '<text x="' + (L - 6) + '" y="' + (+gy + 4).toFixed(1) + '" class="chalk-unit yax">' + lbl + "</text>";
    });
    var fDir = compass(st.flood_dir_deg), eDir = compass(st.ebb_dir_deg);
    txt += '<text x="' + (W - R) + '" y="' + (plotT + 2).toFixed(1) + '" class="chalk-unit dirlab">FLOOD' + (fDir ? " · " + fDir : "") + "</text>";
    txt += '<text x="' + (W - R) + '" y="' + (plotB + 10).toFixed(1) + '" class="chalk-unit dirlab">EBB' + (eDir ? " · " + eDir : "") + "</text>";
    txt += '<text x="' + (W - R) + '" y="' + (mid - 4).toFixed(1) + '" class="chalk-cyan-tx datumlab">0 kt</text>';
    put.box(W - R - 102, W - R, plotT - 12, plotT + 6);
    put.box(W - R - 102, W - R, plotB - 4, plotB + 14);
    put.box(W - R - 62, W - R, mid - 20, mid + 6);
    // Station slack windows (NOAA Table 4 weak-current window around each slack, or merged long slack < 0.5 kt)
    var solar = window.SalishSlack;
    var light = solar && solar.daylight(st,t0,t1);
    var daylightLayer = light ? solar.backdrop(light,t0,t1,L,W-R,T,pb) : "";
    var sws = slackWindows(st.events || [], series, t0, t1, evBounds);
    var nextSw = sws.filter(function (w) { return w.b >= now; })[0] || null;
    sws.forEach(function (w) {
      var a = Math.max(x(w.a), L), b = Math.min(x(w.b), W - R);
      var isNext = nextSw && nextSw.a === w.a && nextSw.b === w.b;
      if (b > a) bands += '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (pb - T) + '" rx="4" class="slackwin' + (isNext ? " next chalk-cyan" : "") + (w.long ? " long" : "") + '"/>';
    });
    // Event dots + dashed 4-3 chalk leaders: max flood/ebb peaks + slack crossings
    var stBounds = coverageBoundsFor(st, predData, "events");
    var evs = (st.events || []).filter(function (e) { var t = e ? parseTs(e.time_utc, stBounds) : NaN; return Number.isFinite(t) && t >= t0 + 10 * 60000 && t <= t1 - 10 * 60000; });
    evs.filter(function (e) { return (e.type === "flood" || e.type === "ebb") && typeof e.speed_kt === "number" && Number.isFinite(e.speed_kt); }).forEach(function (e) {
      var isF = e.type === "flood", val = isF ? e.speed_kt : -e.speed_kt;
      var cx = x(parseTs(e.time_utc, stBounds)), cy = y(val);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3" class="peakdot"/>';
      var l1 = (isF ? "+" : "−") + e.speed_kt.toFixed(1) + " kt", l2 = short(e.time_utc), w = Math.max(textW(l1), textW(l2));
      var y1 = isF ? Math.max(T + 14, cy - 26) : Math.min(pb - 21, cy + 18), y2 = y1 + 15;
      var tries = [cx - w / 2, cx + 8, cx - 8 - w];
      for (var k = 0; k < tries.length; k++) {
        var l = Math.min(Math.max(tries[k], L), W - R - w), r = l + w, tp = y1 - 12, bt = y2 + 3;
        if (nx > l - 4 && nx < r + 4) continue;
        if (onCurve(l, r, tp, bt) || !put.box(l - 2, r + 2, tp - 2, bt + 2)) continue;
        var lx = l + w / 2, ly = isF ? y2 + 3 : y1 - 12;
        leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (isF ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
        txt += '<text x="' + lx.toFixed(1) + '" y="' + y1.toFixed(1) + '" class="chalk-label turnlab">' + esc(l1) + "</text>" +
          '<text x="' + lx.toFixed(1) + '" y="' + y2.toFixed(1) + '" class="chalk-unit turntime">' + esc(l2) + "</text>";
        break;
      }
    });
    evs.filter(function (e) { return e.type === "slack"; }).forEach(function (e) {
      var cx = x(parseTs(e.time_utc, stBounds)), cy = mid;
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="slackdot"/>';
      var sLbl = short(e.time_utc), w = textW(sLbl);
      var yTries = [mid - 14, mid + 20, mid - 30, mid + 34];
      for (var yi = 0; yi < yTries.length; yi++) {
        var yy = yTries[yi], l = Math.min(Math.max(cx - w / 2, L), W - R - w), r = l + w, tp = yy - 12, bt = yy + 2;
        if (nx > l - 4 && nx < r + 4) continue;
        if (onCurve(l, r, tp, bt) || !put.box(l - 2, r + 2, tp - 2, bt + 2)) continue;
        var lx = l + w / 2, ly = yy < mid ? yy + 3 : yy - 12;
        leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (yy < mid ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
        txt += '<text x="' + lx.toFixed(1) + '" y="' + yy.toFixed(1) + '" class="chalk-cyan-tx slacklab">' + esc(sLbl) + "</text>";
        break;
      }
    });
    grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + pb + '" y2="' + pb + '" class="axisline"/>';
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="chalk-unit tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var head = '<p class="chart-h"><b>Current · kt</b><span class="tk">' + esc(st.spot || st.station_name) + " · Flood / Ebb</span></p>";
    var legend = '<p class="tlegend"><i aria-hidden="true"></i><span>Teal estimates weak current (NOAA Table 4, 0.5 kt). Predicted speeds can differ · above 0 = flood, below 0 = ebb.</span></p>';
    if (light) legend = '<p class="sun-key">' + esc(light.label) + '</p>' + legend;
    sws.filter(function(w){return w.long;}).forEach(function(w){
      legend += '<p class="long-plan">Extended weak current · ' + esc(pt(w.a,true)) +
        ' – ' + esc(pt(w.b,true)) + ' · estimated across ' + w.n + ' turns</p>';
    });
    // Soft cyan colored-pencil flood/ebb velocity fill between curve and 0.0 kt baseline (§25.10)
    var area = line + "L" + xy[xy.length - 1][0].toFixed(1) + " " + mid.toFixed(1) + "L" + xy[0][0].toFixed(1) + " " + mid.toFixed(1) + "Z";
    var defs = '<defs><pattern id="st-pc-water" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">' +
      '<line x1="0" y1="0" x2="0" y2="8" class="pencil-hatch-cyan"/></pattern></defs>';
    return head + '<svg class="chart cchart st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(st.spot || st.station_name) + ' flood and ebb current velocity in knots for the next 24 hours, over a zero-knot baseline">' +
      defs + '<rect x="0.5" y="0.5" width="' + (W - 1) + '" height="' + (H - 1) + '" rx="8" class="bb-bg"/>' + daylightLayer +
      '<path d="' + area + '" class="pencil-water"/><path d="' + area + '" fill="url(#st-pc-water)" opacity="0.55"/>' +
      bands + grid + leaders + '<path d="' + line + '" class="chalk-cyan-line curve current"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + pb + '" class="chalk-leader nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="4.5" class="nowdot"/>' : "") + txt + "</svg>" + legend + (approx ? APPROX : "");
  }
  // Current, secondary: one line from the NOAA current station (no plot).
  function currentLine(st, now) {
    var bounds = coverageBoundsFor(st, predData, "events");
    var ev = (st.events || []).filter(function (e) { var t = e ? parseTs(e.time_utc, bounds) : NaN; return Number.isFinite(t) && t > now && t <= now + 24 * HOUR; }).slice(0, 4);
    if (!ev.length) return "";
    var first = true, parts = ev.map(function (e) {
      if (e.type === "slack") { var s = "slack <b>" + esc(pt(e.time_utc)) + "</b>" + (first ? " (predicted turn)" : ""); first = false; return s; }
      return "max " + e.type + " " + (typeof e.speed_kt === "number" && Number.isFinite(e.speed_kt) ? e.speed_kt.toFixed(1) : "?") + " kt at <b>" + esc(pt(e.time_utc)) + "</b>";
    });
    var lw = slackWindows(st.events, st.series_kt, now, now + 24 * HOUR).filter(function (w) { return w.long && w.b >= now; })[0];
    var longNote = lw ? "; estimated weak current " + esc(pt(lw.a, true)) + " – " + esc(pt(lw.b, true)) : "";
    return '<p class="slackcmp curline">Current here: ' + parts.join(", ") + longNote + ". NOAA current station " + esc(st.station_name) + ".</p>";
  }
  function tideChart(t, now, st) { return tideHeroChart(t, now, t.name || "Seattle", chartWidthFor("sheet"), pairedCurrent(t, st)); }

  // ---- tide swing size (Seattle prediction): range of each high↔low exchange ----
  // Small = bottom third of the next 7 days' exchanges, or under 4 ft; big = over 10 ft.
  // Angler guidance, not a NOAA product; the source line says so.
  var SWING_SRC = "Concentrate on slack tides for halibut.";
  var SHEET_SOURCES = [
    { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA CO-OPS tide and current predictions" },
    { href: "https://www.weather.gov/sew/", label: "NWS Seattle marine forecast and alerts" },
    { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" },
    { href: "https://www.spokesman.com/stories/2007/apr/19/theres-hope-for-getting-a-halibut/", label: "Halibut slack-tide notes" },
    { href: "https://www.northwestfishingreports.com/Articles/Details/545", label: "Slack-window notes (Fakkema 2014)" }
  ];
  function sourcesHTML(list) {
    var tagOf = window.SalishRecon && window.SalishRecon.sourceTag;
    return '<details class="srcbox"><summary>Sources (' + list.length + ")</summary><ul>" +
      list.map(function (s) {
        var tag = tagOf ? tagOf({ url: s.href, kind: s.kind }) : "";
        return '<li><a href="' + esc(s.href) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + " ↗</a>" + (tag ? " <small>(" + esc(tag) + ")</small>" : "") + "</li>";
      }).join("") +
      "</ul></details>";
  }
  function safetyHTML(list) {
    return '<p class="fine">Planning only — not for navigation. <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">Check WDFW rules ↗</a> · <a href="#" class="src-open">Sources ▾</a></p>' +
      sourcesHTML(list || SHEET_SOURCES);
  }
  function exchanges(events, bounds) {
    var ev = (events || []).filter(function (e) { return !e || e.type === "high" || e.type === "low"; }), out = [];
    for (var i = 1; i < ev.length; i++) {
      var ea = ev[i - 1], eb = ev[i];
      if (!ea || !eb) continue;
      var ta = parseTs(ea.time_utc, bounds), tb = parseTs(eb.time_utc, bounds);
      var ha = ea.height_ft_mllw, hb = eb.height_ft_mllw;
      if (!Number.isFinite(ta) || !Number.isFinite(tb) || tb <= ta || typeof ha !== "number" || !Number.isFinite(ha) || typeof hb !== "number" || !Number.isFinite(hb)) continue;
      out.push({ a: ea, b: eb, t: ta, tb: tb, ft: Math.abs(hb - ha) });
    }
    return out;
  }
  function swingKind(ex, all, now) {
    var wk = all.filter(function (e) { return e.t >= now - 6 * HOUR && e.t <= now + 7 * 24 * HOUR; }).map(function (e) { return e.ft; }).sort(function (a, b) { return a - b; });
    var third = wk.length >= 3 ? wk[Math.floor((wk.length - 1) / 3)] : 0;
    if (ex.ft > 10) return "big";
    if (ex.ft < 4 || (wk.length >= 3 && ex.ft <= third)) return "small";
    return "";
  }
  function swingsHTML(tide, now) {
    if (!tide || tide.status !== "ok" || !tide.events) return "";
    var all = exchanges(tide.events), list = all.filter(function (e) { return e.tb >= now && e.t <= now + 24 * HOUR; }).slice(0, 4);
    if (!list.length) return "";
    var kinds = {};
    var rows = list.map(function (e) {
      var k = swingKind(e, all, now), ft = (e.b.height_ft_mllw > e.a.height_ft_mllw ? "↑ " : "↓ ") + e.ft.toFixed(1) + " ft"; if (k) kinds[k] = 1;
      var tag = k === "small" ? '<b class="sw-tag small">Small swing · ' + ft + "</b>" : k === "big" ? '<b class="sw-tag big">Big swing · ' + ft + "</b>" : '<b class="sw-tag">' + ft + "</b>";
      var ta = tideTag(tide.events, e.a), tb = tideTag(tide.events, e.b);
      return "<li><span>" + esc(pt(e.t)) + ' <abbr title="' + TIDE_WORD[ta] + '">' + ta + "</abbr> → " + esc(pt(e.tb)) + ' <abbr title="' + TIDE_WORD[tb] + '">' + tb + "</abbr></span>" + tag + "</li>";
    }).join("");
    var notes = (kinds.small ? "<p><b>Small swing</b> — softer current.</p>" : "") +
      (kinds.big ? "<p><b>Big swing</b> — strong current, short slack.</p>" : "");
    return '<details class="tkey swings-fold"><summary>Tide swings · ' + esc(tide.name || "Home") + ' ▾</summary><div class="swings"><ul>' + rows + "</ul>" + notes + '<p class="sw-src">' + SWING_SRC + "</p></div></details>";
  }

  // ---- zoomed USGS satellite picture for the spot card (about 12 x 6 km) ----
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var hw = 6000, hh = 3000;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }

  // ---- theme (dark / light, remembered in localStorage with try/catch; master design §1 as ruled in AO-028.8 §1: a saved theme wins, else Light. The OS preference is not followed) ----
  var THEME_KEY = "st_theme", LEGACY_THEME_KEY = "st-theme";
  var theme = (function () {
    try {
      var saved = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch (e) {}
    return "light";
  })();
  var SUN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var MOON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function applyDocTheme(mode) {
    document.documentElement.dataset.theme = mode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "light" ? "#1C343A" : "#0B0E13");
  }
  applyDocTheme(theme);

  // ---- map ----
  // Minimal inline OpenFreeMap dark/light vector style: eliminates the extra remote
  // style JSON round-trip, unused ne2_shaded source, and boot-time sprite fetch.
  // Optional sources (Satellite, Nautical chart, Depth contours, Launches, Piers,
  // Beaches, Border, Stocked lakes) mount lazily; Roads stay ON by default on the
  // existing openmaptiles source (0 extra sources) and draw above Satellite per DESIGN.md §25.1.
  var OPENMAPTILES_URL = "https://tiles.openfreemap.org/planet";
  var OFM_SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm";
  var PLACE_TEXT = ["coalesce", ["get", "name_en"], ["get", "name"]];
  // A failed font range cancels the entire MapLibre tile, including non-text
  // place icons. An empty protobuf has no glyphs and still lets icons render.
  var glyphHost = "https://tiles.openfreemap.org/fonts/";
  var glyphTemplate = "{fontstack}/{range}.pbf";
  var glyphs = glyphHost + glyphTemplate;
  if (window.maplibregl && typeof maplibregl.addProtocol === "function") {
    var glyphPrefix = "st-glyph://fonts/";
    maplibregl.addProtocol("st-glyph", function (params, controller) {
      var suffix = params.url.slice(glyphPrefix.length);
      if (!params.url.startsWith(glyphPrefix) || !/^[A-Za-z0-9% ,_-]+\/\d+-\d+\.pbf$/.test(suffix)) {
        return Promise.resolve({ data: new ArrayBuffer(0) });
      }
      var signal = controller && controller.signal;
      return fetch(glyphHost + suffix, { signal: signal }).then(function (response) {
        if (!response.ok) throw new Error("Font unavailable");
        return response.arrayBuffer();
      }).then(function (bytes) {
        // A glyph protobuf begins with field 1, wire type 2. Reject HTML portal pages.
        return { data: new Uint8Array(bytes)[0] === 10 ? bytes : new ArrayBuffer(0) };
      }).catch(function (err) {
        if (signal && signal.aborted) throw err;
        return { data: new ArrayBuffer(0) };
      });
    });
    glyphs = glyphPrefix + glyphTemplate;
  }
  function buildBaseStyle(mode) {
    var L = mode === "light";
    var style = {
      version: 8,
      name: "SalishTides",
      sources: {
        openmaptiles: {
          type: "vector",
          url: OPENMAPTILES_URL,
          attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
        }
      },
      glyphs: glyphs,
      layers: [
        { id: "background", type: "background", paint: { "background-color": L ? "#D5D6B9" : "#1E362F" } },
        { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park",
          paint: { "fill-color": L ? "#8DB391" : "#234A35" } },
        // Keep water directly above background/park and strictly BELOW landuse_residential
        // (landMaskAnchor) so chart, contours and st-land-* render over water
        // and clip cleanly at the shoreline (#66).
        { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water",
          paint: { "fill-color": L ? "#91B8BF" : "#0D2833", "fill-antialias": false } },
        { id: "landuse_residential", type: "fill", source: "openmaptiles", "source-layer": "landuse",
          filter: ["==", ["get", "class"], "residential"],
          paint: { "fill-color": L ? "#BEBFA9" : "#10151C", "fill-opacity": L ? 0.55 : 0.45 } },
        // Above land tint and land masks: narrow waterways lack polygon cutouts.
        { id: "st-shoreline", type: "line", source: "openmaptiles", "source-layer": "water",
          paint: { "line-color": L ? "#223F44" : "#26384D", "line-width": 1.25 } },
        { id: "waterway-casing", type: "line", source: "openmaptiles", "source-layer": "waterway",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": L ? "#ECE8DA" : "#070D14",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 4, 14, 5.8] } },
        { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": L ? "#285964" : "#38BDF8",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 2, 14, 3.8] } },
        { id: "railway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10,
          filter: ["all", ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false], ["==", ["get", "class"], "rail"]],
          paint: { "line-color": L ? "#8A907F" : "#232E3A", "line-width": 1, "line-opacity": 0.55 } },
        { id: "boundary_3", type: "line", source: "openmaptiles", "source-layer": "boundary", minzoom: 7,
          filter: ["==", ["get", "admin_level"], 4],
          paint: { "line-color": L ? "#6B7568" : "#2D3B48", "line-dasharray": [2, 2], "line-width": 1 } },
        { id: "boundary_2", type: "line", source: "openmaptiles", "source-layer": "boundary",
          filter: ["==", ["get", "admin_level"], 2],
          paint: { "line-color": L ? "#6B7568" : "#2D3B48", "line-width": 1.4 } },
        { id: "ferry", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 9,
          filter: ["all", ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false], ["==", ["get", "class"], "ferry"]],
          paint: { "line-color": L ? "#DCE6E4" : "#5B7B8C", "line-width": 1.1, "line-dasharray": [4, 4], "line-opacity": L ? 0.65 : 0.55 } },
        { id: "water_name", type: "symbol", source: "openmaptiles", "source-layer": "water_name", minzoom: 7,
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Italic"], "text-size": ["interpolate", ["linear"], ["zoom"], 7, 12, 10, 13, 13, 15], "text-letter-spacing": 0.08, "text-max-width": 8, "text-allow-overlap": false, "text-padding": 6 },
          paint: { "text-color": L ? "rgba(243,239,228,.94)" : "rgba(194,226,245,.92)", "text-halo-color": L ? "rgba(28,52,58,.92)" : "rgba(11,24,38,.92)", "text-halo-width": 1.8 } },
        { id: "label_village", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 11,
          filter: ["==", ["get", "class"], "village"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 12, 13, 13], "text-padding": 6 },
          paint: { "text-color": L ? "#3B4B47" : "#8B9CAC", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.6 } },
        { id: "label_town", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 8,
          filter: ["==", ["get", "class"], "town"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 12, 13], "text-padding": 6 },
          paint: { "text-color": L ? "#283A38" : "#AEBCCB", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.6 } },
        { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 5,
          filter: ["==", ["get", "class"], "city"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 12, 15], "text-padding": 6 },
          paint: { "text-color": L ? "#1A2B2A" : "#D5E0EB", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.94)", "text-halo-width": 1.8 } },
        { id: "label_state", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 5, maxzoom: 9,
          filter: ["==", ["get", "class"], "state"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": 12, "text-letter-spacing": 0.12, "text-transform": "uppercase" },
          paint: { "text-color": L ? "#475A56" : "#738394", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.5 } }
      ]
    };
    return window.SalishLand ? window.SalishLand.attach(style, mode) : style;
  }
  // The view belongs to this visit, never to a shared link or a later visit to the same water.
  function returnCamera() {
    try {
      var c = history.state && history.state.stMapCamera;
      if (c && !c.overview && c.path === location.pathname + location.search &&
          [c.lon, c.lat, c.zoom, c.bearing, c.pitch].every(Number.isFinite) &&
          Math.abs(c.lon) <= 180 && Math.abs(c.lat) <= 85.051129 && c.zoom >= 3.5 && c.zoom <= 17 &&
          Math.abs(c.bearing) <= 180 && c.pitch >= 0 && c.pitch <= 60) return c;
    } catch (e) { /* history may be unavailable */ }
    return null;
  }
  // Public Book -> Map camera links (#map=z/lat/lon). Read-only; never written back into the URL.
  function parseMapHash(hash) {
    var m = /^#map=(\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/.exec(String(hash || ""));
    if (!m) return null;
    var z = Number(m[1]), lat = Number(m[2]), lon = Number(m[3]);
    if (!Number.isFinite(z) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (z < 6 || z > 17 || lat < 45.5 || lat > 49.1 || lon < -125.5 || lon > -116.8) return null;
    return { center: [lon, lat], zoom: z };
  }
  // The fragment contains just a local waypoint ID. A history return or an
  // explicit destination takes precedence over saved Home Water / last view.
  var LAST_VIEW_KEY = "st_last_view_v1";
  var CORE_PUGET_BOUNDS = [[-122.98, 47.20], [-122.33, 48.64]];
  var CORE_PUGET_MIN_ZOOM = 8;
  var CORE_PUGET_MAX_ZOOM = 9.5;
  function readLastView() {
    try {
      if (typeof localStorage === "undefined") return null;
      var v = JSON.parse(localStorage.getItem(LAST_VIEW_KEY) || "null");
      if (v && Number.isFinite(v.lon) && Number.isFinite(v.lat) && Number.isFinite(v.zoom) &&
          Math.abs(v.lon) <= 180 && Math.abs(v.lat) <= 85.051129 && v.zoom >= 3.5 && v.zoom <= 17) {
        return {
          center: [v.lon, v.lat],
          zoom: v.zoom,
          bearing: Number.isFinite(v.bearing) && Math.abs(v.bearing) <= 180 ? v.bearing : 0,
          pitch: Number.isFinite(v.pitch) && v.pitch >= 0 && v.pitch <= 60 ? v.pitch : 0,
          duration: 0,
          source: "last-view"
        };
      }
    } catch (e) { /* storage disabled */ }
    return null;
  }
  function savedWaterView() {
    try {
      var link = /^#wp=(.+)$/i.exec(location.hash || ""), id, point;
      var hasArea = !!onceParam(new URLSearchParams(location.search), "area");
      if (link) {
        id = decodeURIComponent(link[1]);
        var points = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("st-waypoints") || "[]") : [];
        var now = Date.now();
        if (Array.isArray(points)) point = points.find(function (p) {
          if (!p || typeof p !== "object" || Array.isArray(p) || typeof p.id !== "string" || p.id !== id) return false;
          var exp = p.expires_utc != null ? Date.parse(p.expires_utc) : (typeof p.expiresAt === "number" ? p.expiresAt : (p.expiresAt != null ? Number(p.expiresAt) : NaN));
          return !(Number.isFinite(exp) && exp <= now);
        });
      } else if (!/^#map=/.test(location.hash || "") && !hasArea) {
        point = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("st_home_water") || "null") : null;
      }
      if (point && Number.isFinite(point.lon) && Number.isFinite(point.lat) &&
          Math.abs(point.lon) <= 180 && Math.abs(point.lat) <= 85.051129)
        return { center: [point.lon, point.lat], zoom: link ? 12 : 9.2,
          inlandName: !link && /^water-[a-z0-9-]+$/.test(point.id) ? String(point.name || "Freshwater") : "", pin: id, duration: 0, source: link ? "waypoint" : "home-water" };
      if (!link && !/^#map=/.test(location.hash || "") && !hasArea) {
        return readLastView();
      }
    } catch (e) { /* Storage may be disabled, or a private link may be stale. */ }
    return null;
  }
  function onceParam(q, k) {
    var all = q.getAll(k);
    return all.length === 1 ? all[0] : null;
  }
  var FALLBACK_HOME_VIEW = { center: [-122.46, 47.80], zoom: 9.25 };
  function computeCorePugetCamera(vw, vh, pad) {
    var W = Number.isFinite(vw) && vw > 0 ? vw : 1280;
    var isPhone = W < 900;
    // Frame Admiralty Inlet and Edmonds, not the full regional extent.
    // Retain a matching fallback for older cached preview scripts.
    var view = window.SalishStart && window.SalishStart.coreCamera ?
      window.SalishStart.coreCamera(W) : { center: FALLBACK_HOME_VIEW.center.slice(), zoom: isPhone ? 8.6 : FALLBACK_HOME_VIEW.zoom };
    var p = pad || {
      top: isPhone ? 96 : 100,
      bottom: isPhone ? 120 : 32,
      left: isPhone ? 16 : 32,
      right: isPhone ? 16 : 32
    };
    return {
      center: view.center,
      zoom: Math.max(CORE_PUGET_MIN_ZOOM, Math.min(CORE_PUGET_MAX_ZOOM, view.zoom)),
      padding: p,
      bounds: CORE_PUGET_BOUNDS,
      duration: 0,
      source: "core-puget"
    };
  }
  var DEFAULT_WA_BOUNDS = [[-124.85, 45.54], [-116.91, 49.00]];
  function getWaBounds() {
    var b = window.SalishStatewide && window.SalishStatewide.WA_BOUNDS;
    return Array.isArray(b) && b.length === 2 && Array.isArray(b[0]) && Array.isArray(b[1]) ? b : DEFAULT_WA_BOUNDS;
  }
  function overviewPaddingFor(vw, vh) {
    var W = Number.isFinite(vw) && vw > 0 ? vw : 1280;
    var H = Number.isFinite(vh) && vh > 0 ? vh : 800;
    var isPhone = W < 900;
    var isShort = H <= 640;
    var topPad = isPhone ? (isShort ? 132 : 156) : (isShort ? 120 : 148);
    var botPad = isPhone ? (isShort ? 104 : 132) : (isShort ? 44 : 56);
    var leftPad = isPhone ? 16 : (W > 2160 ? Math.round((W - 2160) / 2) + 72 : 72);
    var rightPad = isPhone ? 16 : (W > 2160 ? Math.round((W - 2160) / 2) + 84 : 84);
    if (W - leftPad - rightPad < 220) {
      var sp = Math.max(8, Math.floor((W - 220) / 2));
      leftPad = sp; rightPad = sp;
    }
    if (H - topPad - botPad < 160) {
      topPad = Math.max(56, Math.round(H * 0.18));
      botPad = Math.max(48, Math.round(H * 0.18));
    }
    return { top: topPad, bottom: botPad, left: leftPad, right: rightPad };
  }
  function computeWaOverviewCamera(vw, vh, pad) {
    var b = getWaBounds();
    var lonMin = b[0][0], latMin = b[0][1], lonMax = b[1][0], latMax = b[1][1];
    var W = Number.isFinite(vw) && vw > 0 ? vw : 1280;
    var H = Number.isFinite(vh) && vh > 0 ? vh : 800;
    var p = pad || overviewPaddingFor(W, H);
    function mercY(lat) { return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)); }
    var yMin = mercY(latMin), yMax = mercY(latMax);
    var centerLon = (lonMin + lonMax) / 2;
    var centerLat = (2 * Math.atan(Math.exp((yMin + yMax) / 2)) - Math.PI / 2) * 180 / Math.PI;
    var availW = Math.max(120, W - p.left - p.right);
    var availH = Math.max(120, H - p.top - p.bottom);
    var dxWorld = Math.max(0.0001, (lonMax - lonMin) / 360);
    var dyWorld = Math.max(0.0001, (yMax - yMin) / (2 * Math.PI));
    var zoomX = Math.log2(availW / (512 * dxWorld));
    var zoomY = Math.log2(availH / (512 * dyWorld));
    var zoom = Math.max(3.5, Math.min(8.2, Math.min(zoomX, zoomY)));
    return { center: [Math.round(centerLon * 10000) / 10000, Math.round(centerLat * 10000) / 10000], zoom: Math.round(zoom * 100) / 100, padding: p, bounds: b };
  }
  function hasNonDefaultIntent(op, search) {
    if (op) {
      if (op.source && op.source !== "none") return true;
      if (op.request) return true;
      if (op.plan && (op.plan.activity !== "all" || op.plan.view !== "live" || op.plan.area || op.plan.target || op.plan.month || op.plan.skill)) return true;
    }
    var q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
    var keys = ["area", "spot", "kind", "target", "month", "skill"];
    for (var i = 0; i < keys.length; i++) { if (onceParam(q, keys[i])) return true; }
    var act = onceParam(q, "activity") || onceParam(q, "mode");
    if (act && String(act).trim().toLowerCase() !== "all") return true;
    var vw = onceParam(q, "view");
    if (vw && String(vw).trim().toLowerCase() !== "live") return true;
    return false;
  }
  function isPlainStatewideEntry(cam, hv, sv, op, hash, search) {
    if (cam || hv || sv) return false;
    if (String(hash || "")) return false;
    // First-visit default opens on core Puget Sound holes; WA statewide overview is explicit (?overview=wa).
    var q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
    return onceParam(q, "overview") === "wa";
  }
  // The Census location is a town reference. It cannot represent a launch,
  // a fishing ground, an offshore current station or permission to harvest.
  function coastTown(slug) {
    if (slug !== "neah-bay" && slug !== "westport") return null;
    var name = slug === "neah-bay" ? "Neah Bay" : "Westport";
    var t = (window.SalishTowns || []).find(function (v) { return v[0] === name; });
    return t ? { name: name, slug: slug, lat:t[1], lon:t[2] } : null;
  }
  var camera = returnCamera(), hashView = camera ? null : parseMapHash(location.hash);
  var intent = window.SalishIntent, opening = intent && intent.read();
  var hasAreaQuery = !!onceParam(new URLSearchParams(String(location.search || "").replace(/^\?/, "")), "area");
  var savedView = (camera || hashView || (opening && opening.request) || hasAreaQuery) ? null : savedWaterView();
  if (savedView && savedView.pin) window.SalishOpeningWaypoint = savedView.pin;
  var plainOverview = isPlainStatewideEntry(camera, hashView, savedView, opening, location.hash, location.search);
  var statewideOverview = plainOverview;
  var initW = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : (typeof innerWidth === "number" ? innerWidth : 1280);
  var initH = typeof window !== "undefined" && Number.isFinite(window.innerHeight) ? window.innerHeight : (typeof innerHeight === "number" ? innerHeight : 800);
  var overviewView = plainOverview ? computeWaOverviewCamera(initW, initH) : null;
  var corePugetView = (!camera && !hashView && !savedView && !overviewView) ? computeCorePugetCamera(initW, initH) : null;
  var areaId = onceParam(new URLSearchParams(location.search || ""), "area");
  var tripPoints = window.SalishLakeTrips;
  var initialPlace = !(opening && opening.request) && !window.SalishOpeningWaypoint &&
    (coastTown(areaId) || (tripPoints && tripPoints.find(areaId)));
  var areaView = initialPlace && { center:[initialPlace.lon,initialPlace.lat], zoom:11 };
  var startView = camera ? { center: [camera.lon, camera.lat], zoom: camera.zoom } :
    hashView || savedView || areaView || overviewView || corePugetView || FALLBACK_HOME_VIEW;
  var startBearing = camera ? camera.bearing : (savedView && Number.isFinite(savedView.bearing) ? savedView.bearing : 0);
  var startPitch = camera ? camera.pitch : (savedView && Number.isFinite(savedView.pitch) ? savedView.pitch : 0);
  var map = new maplibregl.Map({
    container: "map",
    style: buildBaseStyle(theme),
    center: startView.center,
    zoom: startView.zoom,
    bearing: startBearing,
    pitch: startPitch,
    minZoom: 3.5,
    maxZoom: 17,
    fadeDuration: 0,
    attributionControl: { compact: true, customAttribution: "Depth: NOAA OCS BlueTopo · Nautical chart (opt-in): NOAA ENC · Imagery: USGS · Terrain: USGS The National Map · Data: NOAA CO-OPS, NDBC" }
  });
  var activeCardRef = null, tappedHole = false;
  var userMovedCamera = false;
  if (typeof map.on === "function") map.on("movestart", function (e) { if (e && e.originalEvent) userMovedCamera = true; });
  function keepCamera() {
    try {
      if (history.state && history.state.stBookMap) return; // Already leaving for the Book.
      if (typeof statewideOverview !== "undefined" && statewideOverview && typeof overviewUserInteracted !== "undefined" && !overviewUserInteracted) {
        // Untouched statewide overview: do not persist a stMapCamera that would override statewide entry on reload.
        if (history.state && history.state.stMapCamera) {
          var clean = Object.assign({}, history.state);
          delete clean.stMapCamera;
          delete clean.stMapCard;
          history.replaceState(clean, "");
        }
        return;
      }
      var p = map.getCenter().wrap();
      var view = { path: location.pathname + location.search, lon: p.lng, lat: p.lat,
        zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
      if (typeof tappedHole !== "undefined" && tappedHole && map.getPadding) view.tapPadding = map.getPadding();
      var clock = typeof window !== "undefined" && window.SalishTime;
      var scrub = clock && window.SalishTimeScrubber;
      if (scrub && scrub.getState) {
        var picked = scrub.getState();
        if (!picked.isNow && picked.targetMs === clock.now()) {
          view.readingTime = {baseMs:picked.baseMs, offsetHours:picked.offsetHours, step:picked.step};
        } else if (clock.live() && onceParam(new URLSearchParams(location.search), "at") != null) view.returnedLive = true;
      }
      // Persist last view for returning visits (restored with duration: 0, never on untouched first load).
      if (userMovedCamera && typeof localStorage !== "undefined" && !statewideOverview) {
        try {
          localStorage.setItem(LAST_VIEW_KEY, JSON.stringify({
            lon: Math.round(p.lng * 100000) / 100000,
            lat: Math.round(p.lat * 100000) / 100000,
            zoom: Math.round(view.zoom * 100) / 100,
            bearing: Math.round(view.bearing * 10) / 10,
            pitch: Math.round(view.pitch * 10) / 10
          }));
        } catch (e2) { /* private mode */ }
      }
      // A mode change can create a fresh history entry while a card stays open.
      var state = Object.assign({}, history.state, { stMapCamera: view });
      if (activeCardRef) state.stMapCard = activeCardRef;
      else delete state.stMapCard;
      history.replaceState(state, "");
    } catch (e) { /* navigation must work even if the browser denies history writes */ }
  }
  // Save before following a link, while the map document is still fully active.
  function resolveLocalWaypointHash(hash) {
    try {
      var m = /^#wp=(.+)$/i.exec(String(hash || ""));
      if (!m) return null;
      var id = decodeURIComponent(m[1]);
      if (!id) return null;
      var points = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("st-waypoints") || "[]") : [];
      if (!Array.isArray(points)) return null;
      var now = Date.now();
      var hit = points.find(function (p) {
        if (!p || typeof p !== "object" || Array.isArray(p)) return false;
        if (typeof p.id !== "string" || p.id !== id) return false;
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false;
        if (Math.abs(p.lat) > 85.051129 || Math.abs(p.lon) > 180) return false;
        var exp = p.expires_utc != null ? Date.parse(p.expires_utc) : (typeof p.expiresAt === "number" ? p.expiresAt : (p.expiresAt != null ? Number(p.expiresAt) : NaN));
        if (Number.isFinite(exp) && exp <= now) return false;
        return true;
      });
      return hit || null;
    } catch (e) { return null; }
  }
  function safeLocationHash() {
    var h = (typeof location !== "undefined" && location && typeof location.hash === "string") ? location.hash : "";
    return /^#wp=/i.test(h) ? "" : h;
  }
  if (resolveLocalWaypointHash(location.hash) !== null) {
    try {
      history.replaceState(history.state, "", location.pathname + (location.search || ""));
    } catch (e) { /* browsing with history disabled */ }
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("a[href]")) keepCamera();
  }, true);
  window.addEventListener("pagehide", keepCamera);
  window.addEventListener("hashchange", function () {
    var wp = resolveLocalWaypointHash(location.hash);
    if (wp !== null) {
      try {
        history.replaceState(history.state, "", location.pathname + (location.search || ""));
      } catch (e) { /* browsing with history disabled */ }
      if (window.SalishWaypoints && typeof window.SalishWaypoints.show === "function") {
        window.SalishWaypoints.show(wp.lat, wp.lon, wp);
      }
      return;
    }
    if (returnCamera()) return;
    var hv = parseMapHash(location.hash);
    if (hv) {
      if (typeof exitStatewideOverview === "function" && statewideOverview) exitStatewideOverview("hash", { lat: hv.center[1], lon: hv.center[0] });
      map.jumpTo({ center: hv.center, zoom: hv.zoom });
    }
  });
  var themeBtn = null;
  function syncThemeBtn() {
    if (!themeBtn) return;
    var light = theme === "light";
    themeBtn.innerHTML = light ? MOON_SVG : SUN_SVG;
    themeBtn.setAttribute("aria-label", light ? "Switch to dark map" : "Switch to light map");
    themeBtn.setAttribute("title", light ? "Switch to dark map" : "Switch to light map");
    themeBtn.setAttribute("aria-pressed", String(light));
  }
  function ThemeControl() {}
  ThemeControl.prototype.onAdd = function () {
    var box = document.createElement("div");
    box.className = "maplibregl-ctrl maplibregl-ctrl-group";
    var b = document.createElement("button");
    b.type = "button";
    b.id = "themeBtn";
    b.className = "st-theme-btn";
    b.addEventListener("click", function () { setTheme(theme === "light" ? "dark" : "light"); });
    box.appendChild(b);
    themeBtn = b;
    syncThemeBtn();
    this._el = box;
    return box;
  };
  ThemeControl.prototype.onRemove = function () {
    if (this._el && this._el.parentNode) this._el.parentNode.removeChild(this._el);
    themeBtn = null;
  };
  map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
  var geolocateCtrl = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true });
  map.addControl(geolocateCtrl, "bottom-right");
  // Keep a working fallback if the shared navigation did not mount.
  document.addEventListener("DOMContentLoaded", function () {
    if (!document.querySelector(".stnav-theme")) map.addControl(new ThemeControl(), "bottom-right");
  });
  map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");
  // Fold compact attribution and hide north-up compass synchronously on
  // construction so bottom-right controls paint in their resting geometry.
  (function () {
    var cont = map.getContainer();
    cont.setAttribute("role", "main");
    cont.classList.add("st-north");
    var cvs = map.getCanvas && map.getCanvas();
    if (cvs) cvs.setAttribute("aria-label", "Interactive Washington fishing map");
    var el = cont.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
    if (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); }
  })();

  // Road network & theme styling (DESIGN.md §25.1):
  //  - Water side stays clean (zero water labels in any mode).
  //  - Roads stay ON by default (remembered in localStorage) and draw ABOVE satellite:
  //    1 px at zoom <= 9, 1.5 px at zoom 10-12, 45% opacity on dark, 55% on light regional roads, full opacity
  //    (warm white #F8FAFC with dark #020617 casing) on satellite.
  var ROADS_KEY = "st-roads-v1";
  var roadsOn = (function () {
    try { return localStorage.getItem(ROADS_KEY) !== "0"; } catch (e) { return true; }
  })();
  var satOn = false;
  // Mount from the locally parsed style. Waiting for MapLibre "load" here
  // deadlocks public pins, cards and NOAA when the remote TileJSON stalls.
  var mapBooted = false;
  var LINE_GEOM = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
  var ROAD_LAYER_IDS = [
    "st-road-service", "st-road-minor", "st-road-arterial-casing", "st-road-arterial",
    "st-road-highway-casing", "st-road-highway", "st-road-motorway-casing", "st-road-motorway",
    "st-road-name-access", "st-road-name-major", "st-shield-other", "st-shield-us", "st-shield-interstate"
  ];
  var roadsAdded = false, spriteLoaded = false;
  window.SalishRoadsOn = roadsOn;
  function ensureRoadLayers() {
    if (!mapBooted || roadsAdded || !map.getSource("openmaptiles")) return;
    roadsAdded = true;
    if (!spriteLoaded && typeof map.setSprite === "function") {
      spriteLoaded = true;
      try { map.setSprite(OFM_SPRITE); } catch (e) { /* skip */ }
    }
    // Insert road lines & shields just below water/place labels — strictly ABOVE sat and boundary_*.
    var roadBefore = map.getLayer("water_name") ? "water_name" : (map.getLayer("label_village") ? "label_village" : (map.getLayer("label_town") ? "label_town" : undefined));
    var labelBefore = roadBefore;
    var add = function (spec, before) { if (!map.getLayer(spec.id)) map.addLayer(spec, before); };
    // DESIGN.md §25.1: roads stay ON by default, draw above satellite, 1 px <= z9, 1.5 px z10-12, 45% dark / 55% light / 100% satellite.
    add({ id: "st-road-service", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 13,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["service", "track"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.7, 16, 1.8] } }, roadBefore);
    // 2. Access roads to launches/piers (visible from z12+)
    add({ id: "st-road-minor", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 12,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "minor"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.0, 14, 1.5, 17, 3.0] } }, roadBefore);
    // 3. Major arterials (secondary, tertiary — casing no wider than §25.1 rule)
    add({ id: "st-road-arterial-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 1.5, 12, 1.5, 15, 2.8] } }, roadBefore);
    add({ id: "st-road-arterial", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 12, 1.5, 15, 2.6] } }, roadBefore);
    // 4. US & state highways (trunk, primary: 1 px <=z9, 1.5 px z10-12; casing no wider than rule)
    add({ id: "st-road-highway-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 7.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 7.5, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.0] } }, roadBefore);
    add({ id: "st-road-highway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6.5, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.0] } }, roadBefore);
    // 5. Interstates (motorway: I-5, I-405, I-90 — 1 px <=z9, 1.5 px z10-12; casing no wider than rule)
    add({ id: "st-road-motorway-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "motorway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.2] } }, roadBefore);
    add({ id: "st-road-motorway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "motorway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.2] } }, roadBefore);
    // 6. Road names (major arterials/highways z12+, access roads to launches z13.5+)
    var roadText = ["coalesce", ["get", "name_en"], ["get", "name"]];
    add({ id: "st-road-name-access", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 13.5,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "minor"], ["has", "name"]],
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": roadText, "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 12, 16, 12.5], "text-max-angle": 30, "text-rotation-alignment": "map" },
      paint: { "text-halo-width": 1.4, "text-halo-blur": 0.4 } }, labelBefore);
    add({ id: "st-road-name-major", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 12,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary", "secondary", "tertiary"], true, false], ["has", "name"]],
      layout: { "symbol-placement": "line", "symbol-spacing": 300, "text-field": roadText, "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 14, 13], "text-max-angle": 30, "text-rotation-alignment": "map" },
      paint: { "text-halo-width": 1.6, "text-halo-blur": 0.4 } }, labelBefore);
    // 7. Highway shields (US Interstate, US Highway, WA State Route, BC Highway)
    var clamp3 = ["min", ["max", ["coalesce", ["get", "ref_length"], 1], 1], 3];
    var clamp6 = ["min", ["max", ["coalesce", ["get", "ref_length"], 1], 1], 6];
    add({ id: "st-shield-other", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 9,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6],
        ["match", ["get", "class"], ["motorway", "trunk", "primary"], true, false],
        ["match", ["get", "network"], ["us-interstate", "us-highway", "us-state"], false, true]],
      layout: { "icon-image": ["concat", "road_", clamp6], "icon-rotation-alignment": "viewport", "icon-size": 1.05,
        "symbol-placement": "line", "symbol-spacing": 360, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport", "text-size": 12 },
      paint: { "text-color": "#16202A" } }, labelBefore);
    add({ id: "st-shield-us", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 8,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6],
        ["match", ["get", "network"], ["us-highway", "us-state"], true, false]],
      layout: { "icon-image": ["case", ["==", ["get", "network"], "us-highway"], ["concat", "us-highway_", clamp3], ["concat", "us-state_", clamp6]],
        "icon-rotation-alignment": "viewport", "icon-size": ["interpolate", ["linear"], ["zoom"], 8, 0.95, 12, 1.15],
        "symbol-placement": "line", "symbol-spacing": 340, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport", "text-size": 12 },
      paint: { "text-color": "#16202A" } }, labelBefore);
    add({ id: "st-shield-interstate", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 7,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6], ["==", ["get", "network"], "us-interstate"]],
      layout: { "icon-image": ["concat", "us-interstate_", clamp3], "icon-rotation-alignment": "viewport",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 7, 1.0, 12, 1.2],
        "symbol-placement": "line", "symbol-spacing": 340, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport",
        "text-size": 12, "text-offset": [0, 0.12] },
      paint: { "text-color": "#16202A" } }, labelBefore);
  }
  function setRoadsVisible(on, persist) {
    roadsOn = !!on;
    window.SalishRoadsOn = roadsOn;
    if (persist) {
      try { localStorage.setItem(ROADS_KEY, roadsOn ? "1" : "0"); } catch (e) { /* private mode */ }
    }
    if (roadsOn) {
      ensureRoadLayers();
      applyMapTheme(theme);
    }
    ROAD_LAYER_IDS.forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", roadsOn ? "visible" : "none");
    });
  }

  function applyMapTheme(mode) {
    if (!map.getStyle()) return;
    var L = mode === "light";
    var set = function (id, k, v) { if (map.getLayer(id)) { try { map.setPaintProperty(id, k, v); } catch (e) { /* skip */ } } };
    // Land, parks, water, boundaries (Blueprint §3B: hand-tinted parchment/pine light chart)
    if (window.SalishLand) window.SalishLand.palette(map, mode);
    set("background", "background-color", L ? "#D5D6B9" : "#1E362F");
    set("park", "fill-color", L ? "#8DB391" : "#234A35");
    set("landuse_residential", "fill-color", L ? "#BEBFA9" : "#10151C");
    set("landuse_residential", "fill-opacity", L ? 0.55 : 0.45);
    set("water", "fill-color", L ? "#91B8BF" : "#0D2833");
    set("st-shoreline", "line-color", L ? "#223F44" : "#26384D");
    set("waterway-casing", "line-color", L ? "#ECE8DA" : "#070D14");
    set("waterway", "line-color", L ? "#285964" : "#38BDF8");
    set("railway", "line-color", L ? "#8A907F" : "#232E3A");
    set("ferry", "line-color", satOn ? "#BAE6FD" : (L ? "#DCE6E4" : "#5B7B8C"));
    set("ferry", "line-opacity", satOn ? 0.8 : (L ? 0.65 : 0.55));
    ["boundary_3", "boundary_2"].forEach(function (id) { set(id, "line-color", L ? "#6B7568" : "#2D3B48"); });
    // Driving road network: warm white #F8FAFC + dark #020617 casing at 100% opacity on Satellite;
    // 45% opacity on dark, 55% on light regional roads (DESIGN.md §25.1); clear contrast on light base.
    if (roadsAdded) {
      if (satOn) {
        set("st-road-service", "line-color", "#E2E8F0");
        set("st-road-service", "line-opacity", 0.7);
        set("st-road-minor", "line-color", "#E2E8F0");
        set("st-road-minor", "line-opacity", 0.85);
        set("st-road-arterial-casing", "line-color", "#020617");
        set("st-road-arterial-casing", "line-opacity", 0.85);
        set("st-road-arterial", "line-color", "#F8FAFC");
        set("st-road-arterial", "line-opacity", 1);
        set("st-road-highway-casing", "line-color", "#020617");
        set("st-road-highway-casing", "line-opacity", 0.85);
        set("st-road-highway", "line-color", "#F8FAFC");
        set("st-road-highway", "line-opacity", 1);
        set("st-road-motorway-casing", "line-color", "#020617");
        set("st-road-motorway-casing", "line-opacity", 0.85);
        set("st-road-motorway", "line-color", "#F8FAFC");
        set("st-road-motorway", "line-opacity", 1);
        set("st-road-name-access", "text-color", "#F8FAFC");
        set("st-road-name-access", "text-halo-color", "rgba(2,6,23,.95)");
        set("st-road-name-major", "text-color", "#F8FAFC");
        set("st-road-name-major", "text-halo-color", "rgba(2,6,23,.95)");
        ["st-shield-interstate", "st-shield-us", "st-shield-other"].forEach(function (id) {
          set(id, "icon-opacity", 1);
          set(id, "text-opacity", 1);
          set(id, "text-color", "#16202A");
        });
        set("st-road-name-access", "text-opacity", 1);
        set("st-road-name-major", "text-opacity", 1);
      } else {
        var darkOp = 0.45;
        var lightOp = 0.55;
        set("st-road-service", "line-color", L ? "#8E978C" : "#283644");
        set("st-road-service", "line-opacity", L ? 0.48 : 0.34);
        set("st-road-minor", "line-color", L ? "#7D887E" : "#3B4D5E");
        set("st-road-minor", "line-opacity", L ? 0.54 : 0.4);
        set("st-road-arterial-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-arterial-casing", "line-opacity", L ? 0.55 : 0.4);
        set("st-road-arterial", "line-color", L ? "#989C8A" : "#44596D");
        set("st-road-arterial", "line-opacity", L ? lightOp : darkOp);
        set("st-road-highway-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-highway-casing", "line-opacity", L ? lightOp : 0.4);
        set("st-road-highway", "line-color", L ? "#989C8A" : "#52697F");
        set("st-road-highway", "line-opacity", L ? lightOp : darkOp);
        set("st-road-motorway-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-motorway-casing", "line-opacity", L ? lightOp : 0.4);
        set("st-road-motorway", "line-color", L ? "#989C8A" : "#647B91");
        set("st-road-motorway", "line-opacity", L ? lightOp : darkOp);
        set("st-road-name-access", "text-color", L ? "#3B4B47" : "#8FA0B0");
        set("st-road-name-access", "text-halo-color", L ? "rgba(243,239,228,.9)" : "rgba(11,14,19,.92)");
        set("st-road-name-access", "text-opacity", L ? 0.85 : 0.5);
        set("st-road-name-major", "text-color", L ? "#283A38" : "#9FB0C0");
        set("st-road-name-major", "text-halo-color", L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)");
        set("st-road-name-major", "text-opacity", L ? 0.88 : 0.55);
        ["st-shield-interstate", "st-shield-us", "st-shield-other"].forEach(function (id) {
          set(id, "icon-opacity", L ? 0.72 : 0.46);
          set(id, "text-opacity", L ? 0.85 : 0.58);
          set(id, "text-color", "#1A2B2A");
        });
      }
    }
    // Water & place labels
    set("water_name", "text-color", satOn ? "#E0F2FE" : (L ? "rgba(243,239,228,.94)" : "rgba(194,226,245,.92)"));
    set("water_name", "text-halo-color", satOn ? "rgba(2,6,23,.95)" : (L ? "rgba(28,52,58,.92)" : "rgba(11,24,38,.92)"));
    set("water_name", "text-halo-width", satOn ? 2.0 : 1.8);
    var placeInk = {
      label_city: L ? "#1A2B2A" : "#D5E0EB",
      label_town: L ? "#283A38" : "#AEBCCB",
      label_village: L ? "#3B4B47" : "#8B9CAC",
      label_state: L ? "#475A56" : "#738394"
    };
    ["label_village", "label_town", "label_city", "label_state"].forEach(function (id) {
      set(id, "text-color", satOn ? "#F8FAFC" : placeInk[id]);
      set(id, "text-halo-color", satOn ? "rgba(2,6,23,.95)" : (L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)"));
      set(id, "text-halo-width", id === "label_city" ? 1.8 : 1.6);
    });
    // NOAA nautical chart raster (dark inverted vs natural day chart)
    if (map.getLayer("chart")) {
      var cp = L ? CHART_PAINT_LIGHT : CHART_PAINT;
      Object.keys(cp).forEach(function (k) { set("chart", k, cp[k]); });
    }
  }

  // ---- exact beach-line land mask (issue #63) ----
  // Inverts OpenMapTiles' own `water` vector polygons per tile onto a 512x512 canvas
  // (using Canvas 2D nonzero destination-out, which handles touching/overlapping water
  // features and islands inside water cleanly without triangulation artifacts) so
  // chart + depth-band layers can never bleed onto land at any zoom (even where NOAA's
  // coarse US3 overview cell overlaps Whidbey at z<=9 or ENC/OSM shorelines differ).
  // Fetches the exact same cached OpenFreeMap .pbf tiles; zero extra repo files.
  var landTileTpl = null, landThemeLoaded = {};
  var LAND_BG = { dark: "#1E362F", light: "#D5D6B9" };
  var PARK_BG = { dark: "#234A35", light: "#8DB391" };
  function mvtVarint(b, s) {
    var r = 0, sh = 0, c;
    do { c = b[s.p++]; r |= (c & 127) << sh; sh += 7; } while (c & 128);
    return r >>> 0;
  }
  function mvtSkip(b, s, wt) {
    if (wt === 0) mvtVarint(b, s);
    else if (wt === 1) s.p += 8;
    else if (wt === 2) { var sl = mvtVarint(b, s); s.p += sl; }
    else if (wt === 5) s.p += 4;
  }
  function mvtMaskLayers(buf) {
    var b = new Uint8Array(buf), s = { p: 0 }, n = b.length;
    var out = { bytes: b, waterExt: 4096, water: [], parkExt: 4096, park: [] };
    while (s.p < n) {
      var tag = mvtVarint(b, s), fn = tag >>> 3, wt = tag & 7;
      if (fn === 3 && wt === 2) {
        var len = mvtVarint(b, s), end = s.p + len, ls = { p: s.p };
        s.p = end;
        var name = "", ext = 4096, fraws = [];
        while (ls.p < end) {
          var lt = mvtVarint(b, ls), lfn = lt >>> 3, lwt = lt & 7;
          if (lfn === 1 && lwt === 2) {
            var nl = mvtVarint(b, ls);
            name = "";
            for (var i = 0; i < nl; i++) name += String.fromCharCode(b[ls.p + i]);
            ls.p += nl;
          } else if (lfn === 5 && lwt === 0) {
            ext = mvtVarint(b, ls);
          } else if (lfn === 2 && lwt === 2) {
            var fl = mvtVarint(b, ls);
            if (name === "" || name === "water" || name === "park") fraws.push([ls.p, ls.p + fl]);
            ls.p += fl;
          } else mvtSkip(b, ls, lwt);
        }
        if (name !== "water" && name !== "park") continue;
        var target = name === "water" ? out.water : out.park;
        if (name === "water") out.waterExt = ext || 4096; else out.parkExt = ext || 4096;
        for (var fi = 0; fi < fraws.length; fi++) {
          var fs = { p: fraws[fi][0] }, fend = fraws[fi][1], ftype = 0, gs = 0, ge = 0;
          while (fs.p < fend) {
            var ft = mvtVarint(b, fs), ffn = ft >>> 3, fwt = ft & 7;
            if (ffn === 3 && fwt === 0) ftype = mvtVarint(b, fs);
            else if (ffn === 4 && fwt === 2) { var gl = mvtVarint(b, fs); gs = fs.p; ge = fs.p + gl; fs.p = ge; }
            else mvtSkip(b, fs, fwt);
          }
          if (ftype === 3 && ge > gs) target.push([gs, ge]);
        }
      } else mvtSkip(b, s, wt);
    }
    return out;
  }
  function drawMvtPolys(ctx, b, feats, sc) {
    for (var i = 0; i < feats.length; i++) {
      var gs = { p: feats[i][0] }, ge = feats[i][1], x = 0, y = 0;
      ctx.beginPath();
      while (gs.p < ge) {
        var ci = mvtVarint(b, gs), cmd = ci & 7, cnt = ci >>> 3;
        if (cmd === 1) {
          for (var k = 0; k < cnt; k++) {
            var dx = mvtVarint(b, gs), dy = mvtVarint(b, gs);
            x += (dx >>> 1) ^ -(dx & 1); y += (dy >>> 1) ^ -(dy & 1);
            ctx.moveTo(x * sc, y * sc);
          }
        } else if (cmd === 2) {
          for (var k2 = 0; k2 < cnt; k2++) {
            var dx2 = mvtVarint(b, gs), dy2 = mvtVarint(b, gs);
            x += (dx2 >>> 1) ^ -(dx2 & 1); y += (dy2 >>> 1) ^ -(dy2 & 1);
            ctx.lineTo(x * sc, y * sc);
          }
        } else if (cmd === 7) ctx.closePath();
      }
      ctx.fill("nonzero");
    }
  }
  function renderLandTile(buf, mode) {
    var SZ = 512, c = document.createElement("canvas");
    c.width = SZ; c.height = SZ;
    var ctx = c.getContext("2d");
    ctx.fillStyle = LAND_BG[mode] || LAND_BG.dark;
    ctx.fillRect(0, 0, SZ, SZ);
    if (buf && buf.byteLength) {
      var parsed = mvtMaskLayers(buf);
      // Paint Positron park tint onto land BEFORE punching out water, so land parks
      // (Olympic NF, Deception Pass SP) keep their tint while water stays 100% clear.
      if (parsed.park.length) {
        ctx.fillStyle = PARK_BG[mode] || PARK_BG.dark;
        drawMvtPolys(ctx, parsed.bytes, parsed.park, SZ / parsed.parkExt);
      }
      if (parsed.water.length) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "#000";
        drawMvtPolys(ctx, parsed.bytes, parsed.water, SZ / parsed.waterExt);
      }
    }
    return new Promise(function (resolve, reject) {
      c.toBlob(function (blob) {
        if (!blob) return reject(new Error("land mask blob failed"));
        blob.arrayBuffer().then(resolve, reject);
      }, "image/png");
    });
  }
  if (window.maplibregl && typeof maplibregl.addProtocol === "function" && !window.__stLandProtocol) {
    window.__stLandProtocol = true;
    maplibregl.addProtocol("st-land", function (params, abortController) {
      var m = /^st-land:\/\/(dark|light)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      if (!m || !landTileTpl) return Promise.resolve({ data: new ArrayBuffer(0) });
      var mode = m[1];
      var url = landTileTpl.replace("{z}", m[2]).replace("{x}", m[3]).replace("{y}", m[4]);
      return fetch(url, { signal: abortController && abortController.signal }).then(function (r) {
        if (r.status === 204 || r.status === 404) return { data: new ArrayBuffer(0) }; // fail open: never hide water
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.arrayBuffer().then(function (buf) {
          return renderLandTile(buf, mode).then(function (png) { return { data: png }; });
        });
      });
    });
  }
  function isSatOn() {
    var r = document.querySelector('input[name="base"][value="sat"]');
    return !!(r && r.checked);
  }
  function landMaskAnchor() {
    return ["landcover_ice_shelf", "landuse_residential", "road_area_pier", "st-road-service", "boundary_3", "label_town"].filter(function (id) { return !!map.getLayer(id); })[0];
  }
  function ensureLandMaskLayer(mode) {
    if (!landTileTpl || !map.getStyle()) return;
    var lid = "st-land-" + mode;
    if (landThemeLoaded[mode] || map.getLayer(lid)) return;
    landThemeLoaded[mode] = true;
    var omt = map.getSource("openmaptiles");
    var maxz = (omt && typeof omt.maxzoom === "number") ? omt.maxzoom : 14;
    if (!map.getSource(lid)) {
      map.addSource(lid, { type: "raster", tiles: ["st-land://" + mode + "/{z}/{x}/{y}"], tileSize: 512, maxzoom: maxz });
    }
    map.addLayer({ id: lid, type: "raster", source: lid, paint: { "raster-fade-duration": 0 }, layout: { visibility: "none" } }, landMaskAnchor());
  }
  function syncWaterMask() {
    if (!map || !map.getStyle()) return;
    var satOn = isSatOn();
    var chartOn = map.getLayer("chart") && map.getLayoutProperty("chart", "visibility") !== "none";
    var depthOn = map.getLayer("contours") && map.getLayoutProperty("contours", "visibility") !== "none";
    // NOAA bands are already clipped to the ENC shoreline. The opaque
    // land mask is only needed over the optional nautical raster. Drawing
    // a second set of land tiles on every pan would hide the USGS relief.
    var needMask = !satOn && chartOn;
    if (needMask) ensureLandMaskLayer(theme);
    ["dark", "light"].forEach(function (m) {
      var lid = "st-land-" + m;
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", (needMask && theme === m) ? "visible" : "none");
    });
    // Survey strokes sit below the land masks on Map and above imagery on
    // Satellite. Keep rivers on top of the mask and residential tint in both.
    var anchor = landMaskAnchor();
    var satBefore = map.getLayer("boundary_3") ? "boundary_3"
      : (map.getLayer("st-road-service") ? "st-road-service"
      : (map.getLayer("label_town") ? "label_town" : undefined));
    var survey = ["chart", "depth-bands", "depth-target", "depth-target-edge",
      "contours-minor-case", "contours-minor", "contours-case", "contours", "contours-label"];
    if (!satOn) survey.push("st-land-dark", "st-land-light");
    survey.forEach(function (id) {
      if (map.getLayer(id)) map.moveLayer(id, satOn ? satBefore : anchor);
    });
    var riverBefore = !satOn && map.getLayer("railway") ? "railway" : satBefore;
    ["st-shoreline", "waterway-casing", "waterway"].forEach(function (id) {
      if (map.getLayer(id)) map.moveLayer(id, riverBefore);
    });
  }
  window.SalishSyncWaterMask = syncWaterMask;

  function setTheme(mode) {
    mode = mode === "light" ? "light" : "dark";
    theme = mode;
    try { localStorage.setItem(THEME_KEY, mode); } catch (e) { /* private mode */ }
    applyDocTheme(mode);
    syncThemeBtn();
    applyMapTheme(mode);
    syncWaterMask();
    try { window.dispatchEvent(new CustomEvent("salish:theme", { detail: { theme: mode } })); } catch (e) { /* old browser */ }
  }
  window.SalishTheme = { get: function () { return theme; }, set: setTheme, toggle: function () { setTheme(theme === "light" ? "dark" : "light"); } };

  // Lazy raster sources: never call map.addSource() for Satellite or Nautical chart until toggled ON.
  // Satellite sits strictly BELOW boundaries, st-road-*, st-shield-*, and place labels so roads draw ABOVE satellite.
  function ensureSat() {
    if (!mapBooted || map.getSource("sat")) return;
    var before = map.getLayer("boundary_3") ? "boundary_3"
      : (map.getLayer("st-road-service") ? "st-road-service"
      : (map.getLayer("label_town") ? "label_town"
      : (map.getLayer("chart") ? "chart"
      : (map.getLayer("contours-minor-case") ? "contours-minor-case" : undefined))));
    map.addSource("sat", { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 16, attribution: "USGS The National Map" });
    map.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "visible" } }, before);
  }
  function ensureChart() {
    if (!mapBooted || map.getSource("chart")) return;
    var before = map.getLayer("contours-minor-case") ? "contours-minor-case" : (map.getLayer("contours") ? "contours" : landMaskAnchor());
    map.addSource("chart", { type: "raster", tiles: [CHART], tileSize: 512, attribution: "NOAA Office of Coast Survey" });
    map.addLayer({ id: "chart", type: "raster", source: "chart", paint: theme === "light" ? CHART_PAINT_LIGHT : CHART_PAINT, layout: { visibility: "visible" } }, before);
  }
  // Reversible raster-first basemap mode (?raster=1 or layer switch).
  // Uses ONLY existing CSP-allowed sources (USGS National Map imagery + optional NOAA ENC overlay).
  var RASTER_PARAM = (function (q) { return q.getAll("raster").length === 1 && q.get("raster") === "1"; })(new URLSearchParams(String(location.search || "").replace(/^\?/, "")));
  var basemapMode = RASTER_PARAM ? "raster" : "vector";
  function setBasemapMode(mode, persist) {
    basemapMode = mode === "raster" ? "raster" : "vector";
    var wantRaster = basemapMode === "raster";
    satOn = wantRaster;
    if (wantRaster && mapBooted) ensureSat();
    if (map.getLayer("sat")) map.setLayoutProperty("sat", "visibility", wantRaster ? "visible" : "none");
    if (wantRaster && roadsOn && !roadsAdded) setRoadsVisible(true, false);
    else if (mapBooted) applyMapTheme(theme);
    var rb = document.querySelector('input[data-layer="rasterBase"]');
    if (rb && rb.checked !== wantRaster) rb.checked = wantRaster;
    var satRadio = document.querySelector('input[name="base"][value="' + (wantRaster ? "sat" : "map") + '"]');
    if (satRadio && !satRadio.checked) satRadio.checked = true;
    if (persist) {
      try {
        var baseSearch = (window.SalishMapIntent && typeof window.SalishMapIntent.sanitizeSearch === "function")
          ? window.SalishMapIntent.sanitizeSearch(location.search || "")
          : (location.search || "");
        var q = new URLSearchParams(baseSearch);
        if (wantRaster) q.set("raster", "1"); else q.delete("raster");
        var qs = q.toString();
        history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + safeLocationHash());
      } catch (e) { /* private mode */ }
    }
    syncWaterMask();
    return basemapMode;
  }
  window.SalishBasemap = {
    getMode: function () { return basemapMode; },
    setMode: setBasemapMode,
    isRaster: function () { return basemapMode === "raster"; },
    sources: {
      rasterImagery: SAT,
      nauticalOverlay: CHART_EXPORT
    }
  };

  // Place names master toggle (controls base map text label layers cleanly).
  var PLACE_NAME_LAYERS = ["water_name", "label_village", "label_town", "label_city", "label_state"];
  function setPlaceNamesVisible(on) {
    var vis = on ? "visible" : "none";
    PLACE_NAME_LAYERS.forEach(function (id) {
      if (map.getLayer(id)) {
        try { map.setLayoutProperty(id, "visibility", vis); } catch (e) {}
      }
    });
  }

  // Shore access master toggle (groups launches, piers, and beaches together).
  function setShoreAccessVisible(on) {
    var want = !!on;
    ["launch", "pier", "beach"].forEach(function (k) {
      var cb = document.querySelector('input[data-place="' + k + '"]');
      if (cb && !cb.disabled && cb.checked !== want) {
        cb.checked = want;
        cb.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  }

  // Unified 3-shape markers (brass accent):
  // - Fishing holes: brass ring (6px radius, 2.2px stroke); selected 8px brass fill + halo.
  // - Tide & current stations: hollow tide-teal ring (.mk CSS).
  // - Shore access (launches/piers/beaches): small muted grey dot.
  var selectedHoleId = null;
  var unifiedStylesAppliedKey = "";
  function brassColor(light) { return light ? "#C9A441" : "#D9B44A"; }
  function surfaceColor(light) { return light ? "#F8F3E6" : "#0A1A17"; }
  function shoreDotColor(light) { return light ? "#5B6B65" : "#8FA39E"; }
  function hasMarkerMapStyle() {
    try { return !!(map && typeof map.getStyle === "function" && map.getStyle()); } catch (e) { return false; }
  }
  function safeMarkerLayer(id) {
    try { return map && typeof map.getLayer === "function" ? map.getLayer(id) : undefined; } catch (e) { return undefined; }
  }
  function safeMarkerSource(id) {
    try { return map && typeof map.getSource === "function" ? map.getSource(id) : undefined; } catch (e) { return undefined; }
  }
  function computeUnifiedMarkerKey(light) {
    var hasHs = safeMarkerLayer("hs-pt") ? 1 : 0;
    var hsSrc = safeMarkerSource("hs-pts") ? 1 : 0;
    var hsSel = safeMarkerLayer("st-hole-sel-halo") ? 1 : 0;
    var plSig = ["pl-launch", "pl-pier", "pl-beach"].map(function (src) {
      var pt = safeMarkerLayer(src + "-pt");
      var vis = "";
      if (pt && typeof map.getLayoutProperty === "function") {
        try { vis = map.getLayoutProperty(src + "-pt", "visibility") || "visible"; } catch (e) {}
      }
      return (safeMarkerSource(src) ? 1 : 0) + "" + (pt ? 1 : 0) + "" + (safeMarkerLayer(src + "-st-dot") ? 1 : 0) + ":" + vis;
    }).join(",");
    return (light ? "L" : "D") + "|" + hasHs + hsSrc + hsSel + "|" + plSig + "|" + (selectedHoleId || "");
  }
  function applyUnifiedMarkerStyles(force) {
    if (!mapBooted || !map) return;
    var light = theme === "light";
    var key = computeUnifiedMarkerKey(light);
    if (!force && unifiedStylesAppliedKey && key === unifiedStylesAppliedKey) return;
    if (!hasMarkerMapStyle()) { unifiedStylesAppliedKey = ""; return; }
    unifiedStylesAppliedKey = key;
    var brass = brassColor(light), surf = surfaceColor(light), shore = shoreDotColor(light);
    if (map.getLayer("hs-pt")) {
      try {
        map.setPaintProperty("hs-pt", "circle-radius", 6);
        map.setPaintProperty("hs-pt", "circle-color", surf);
        map.setPaintProperty("hs-pt", "circle-stroke-color", brass);
        map.setPaintProperty("hs-pt", "circle-stroke-width", 2.2);
        map.setPaintProperty("hs-pt", "circle-stroke-opacity", 1);
      } catch (e) {}
    }
    if (map.getLayer("hs-dot")) {
      try { map.setPaintProperty("hs-dot", "circle-opacity", 0); } catch (e) {}
    }
    if (map.getLayer("hs-cl")) {
      try {
        map.setPaintProperty("hs-cl", "circle-color", surf);
        map.setPaintProperty("hs-cl", "circle-stroke-color", brass);
        map.setPaintProperty("hs-cl", "circle-stroke-width", 2.2);
      } catch (e) {}
    }
    if (map.getLayer("hs-cn")) {
      try { map.setPaintProperty("hs-cn", "text-color", light ? "#1B2B27" : "#EFE7D3"); } catch (e) {}
    }
    // Selected hole: 8px solid brass fill + halo on top of hs-pt.
    if (map.getSource("hs-pts")) {
      var selFilter = selectedHoleId ? ["all", ["!", ["has", "point_count"]], ["==", ["get", "id"], selectedHoleId]] : ["==", ["get", "id"], "__none__"];
      if (!map.getLayer("st-hole-sel-halo")) {
        try {
          map.addLayer({ id: "st-hole-sel-halo", type: "circle", source: "hs-pts", filter: selFilter,
            paint: { "circle-radius": 15, "circle-color": brass, "circle-opacity": 0.24, "circle-stroke-width": 0 } });
          map.addLayer({ id: "st-hole-sel", type: "circle", source: "hs-pts", filter: selFilter,
            paint: { "circle-radius": 8, "circle-color": brass, "circle-stroke-color": surf, "circle-stroke-width": 2 } });
        } catch (e) {}
      } else {
        try {
          map.setFilter("st-hole-sel-halo", selFilter);
          map.setFilter("st-hole-sel", selFilter);
          map.setPaintProperty("st-hole-sel-halo", "circle-color", brass);
          map.setPaintProperty("st-hole-sel", "circle-color", brass);
          map.setPaintProperty("st-hole-sel", "circle-stroke-color", surf);
        } catch (e) {}
      }
    }
    // Shore access (launches/piers/beaches): unified small muted grey dot.
    ["pl-launch", "pl-pier", "pl-beach"].forEach(function (src) {
      if (!map.getSource(src)) return;
      var ptLayer = src + "-pt";
      if (map.getLayer(ptLayer)) {
        try { map.setPaintProperty(ptLayer, "icon-opacity", 0); } catch (e) {}
      }
      var dotId = src + "-st-dot";
      if (!map.getLayer(dotId)) {
        try {
          var vis = map.getLayer(ptLayer) ? (map.getLayoutProperty(ptLayer, "visibility") || "visible") : "visible";
          map.addLayer({ id: dotId, type: "circle", source: src, filter: ["!", ["has", "point_count"]],
            layout: { visibility: vis },
            paint: { "circle-radius": 4, "circle-color": shore, "circle-stroke-color": surf, "circle-stroke-width": 1 } },
            map.getLayer(src + "-lab") ? src + "-lab" : undefined);
        } catch (e) {}
      } else {
        try {
          map.setPaintProperty(dotId, "circle-color", shore);
          map.setPaintProperty(dotId, "circle-stroke-color", surf);
          if (map.getLayer(ptLayer)) {
            map.setLayoutProperty(dotId, "visibility", map.getLayoutProperty(ptLayer, "visibility") || "visible");
          }
        } catch (e) {}
      }
      if (map.getLayer(src + "-cl")) {
        try {
          map.setPaintProperty(src + "-cl", "circle-radius", ["step", ["get", "point_count"], 8, 10, 10, 40, 12]);
          map.setPaintProperty(src + "-cl", "circle-color", light ? "#5B6B65" : "#244740");
          map.setPaintProperty(src + "-cl", "circle-opacity", 0.93);
          map.setPaintProperty(src + "-cl", "circle-stroke-color", surf);
          map.setPaintProperty(src + "-cl", "circle-stroke-width", 1.2);
        } catch (e) {}
      }
    });
    unifiedStylesAppliedKey = computeUnifiedMarkerKey(light);
  }
  function setSelectedHole(id, band) {
    selectedHoleId = id ? String(id) : null;
    applyUnifiedMarkerStyles(true);
    if (selectedHoleId && band && !window.pmtiles && typeof bootPmtilesEarly === "function") {
      bootPmtilesEarly(true);
    }
    if (window.SalishDepth) {
      if (selectedHoleId && band && typeof window.SalishDepth.setTargetBand === "function") {
        try { window.SalishDepth.setTargetBand(band); } catch (e) {}
      } else if (!selectedHoleId && typeof window.SalishDepth.clearTargetBand === "function") {
        try { window.SalishDepth.clearTargetBand(); } catch (e) {}
      }
    }
    renderDepthLegend();
  }
  function parseTargetBand(raw) {
    if (Array.isArray(raw) && raw.length === 2 && Number.isFinite(Number(raw[0])) && Number.isFinite(Number(raw[1]))) {
      return [Number(raw[0]), Number(raw[1])];
    }
    if (typeof raw === "string") {
      var m = /(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)/i.exec(raw);
      if (m) return [Number(m[1]), Number(m[2])];
    }
    return null;
  }
  function renderDepthLegend() {
    var host = document.getElementById("stDepthLegend");
    if (!host) {
      var sheetEl = document.getElementById("sheet");
      if (!sheetEl) return;
      host = document.createElement("div");
      host.id = "stDepthLegend";
      host.className = "st-depth-legend";
      host.setAttribute("aria-label", "Chart legend");
      var safeEl = document.getElementById("sheetSafe");
      if (safeEl && safeEl.parentNode === sheetEl) sheetEl.insertBefore(host, safeEl);
      else sheetEl.appendChild(host);
    }
    var depthOn = true;
    var depthCb = document.querySelector('input[data-layer="depth"]');
    if (depthCb) depthOn = !!depthCb.checked;
    var leg = window.SalishDepth && typeof window.SalishDepth.getLegend === "function" ? window.SalishDepth.getLegend() : null;
    var html = '<div class="st-lg-markers" aria-hidden="true">' +
      '<span><i class="lg-hole"></i>Hole</span>' +
      '<span><i class="lg-stn"></i>Station</span>' +
      '<span><i class="lg-shore"></i>Shore</span>' +
      '</div>';
    if (depthOn && leg && Array.isArray(leg.bands) && leg.bands.length) {
      html += '<div class="st-lg-ramp"><b>Depth (' + esc(leg.unit || "ft MLLW") + ')</b>' +
        '<div class="st-lg-swatches">' +
        leg.bands.map(function (b, idx) {
          var t = leg.activeTarget;
          var active = false;
          if (t) {
            if (Array.isArray(t.bandIndexes)) active = t.bandIndexes.indexOf(idx) >= 0;
            else if (Array.isArray(t)) active = b.min === t[0] && b.max === t[1];
            else if (typeof t.min === "number") active = b.min === t.min && (t.max == null ? b.max == null : b.max === t.max);
          }
          return '<span class="st-lg-step' + (active ? ' is-target' : '') + '" title="' + esc(b.label) + '"><i style="background:' + esc(b.color) + '"></i><small>' + esc(b.label) + '</small></span>';
        }).join("") +
        '</div></div>';
    }
    host.innerHTML = html;
  }
  function mountTimeScrubber() {
    if (!window.SalishTimeScrubber || typeof window.SalishTimeScrubber.mount !== "function") return;
    var host = document.getElementById("stTimeScrubber");
    if (!host) {
      var sheetEl = document.getElementById("sheet");
      if (!sheetEl) return;
      host = document.createElement("div");
      host.id = "stTimeScrubber";
      host.className = "st-time-scrubber-slot";
      var rows = sheetEl.querySelector(".rows");
      if (rows && rows.parentNode) rows.parentNode.insertBefore(host, rows.nextSibling);
      else sheetEl.appendChild(host);
    }
    if (host.dataset.mounted === "1") return;
    try {
      window.SalishTimeScrubber.mount(host);
      host.dataset.mounted = "1";
    } catch (e) { /* safe feature detect */ }
  }
  // Compact 1-tap Regions & Freshwater jump control (no intrusive blocking banner).
  var regionJumpApi = null;
  function mountRegionJump() {
    if (document.getElementById("stRegionJump")) return;
    var wrap = document.createElement("div");
    wrap.id = "stRegionJump";
    wrap.className = "st-region-jump";
    var trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = "stRegionJumpBtn";
    trigger.className = "st-region-btn";
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-controls", "stRegionMenu");
    trigger.innerHTML = '<span>Regions</span><span aria-hidden="true">▾</span>';
    var menu = document.createElement("div");
    menu.id = "stRegionMenu";
    menu.className = "st-region-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    function buildMenu() {
      var regions = (window.SalishStatewide && Array.isArray(window.SalishStatewide.REGIONS)) ? window.SalishStatewide.REGIONS : [];
      var items = [
        '<button type="button" role="menuitem" data-rj="core"><b>Puget Sound</b><small>Core holes &amp; depth</small></button>',
        '<button type="button" role="menuitem" data-rj="freshwater"><b>Freshwater</b><small>Rivers &amp; lakes</small></button>',
        '<button type="button" role="menuitem" data-rj="wa"><b>All Washington</b><small>Statewide overview</small></button>'
      ].concat(regions.map(function (rg) {
        return '<button type="button" role="menuitem" data-rj-region="' + esc(rg.id) + '"><span>' + esc(rg.name) + '</span></button>';
      }));
      menu.innerHTML = items.join("");
    }
    function regionItems() {
      return Array.prototype.slice.call(menu.querySelectorAll('button[role="menuitem"]:not([disabled])'));
    }
    function focusRegionReturn() {
      if (trigger.offsetParent !== null) { trigger.focus({ preventScroll: true }); return; }
      var mt = document.getElementById("mapToolsBtn");
      if (mt && mt.offsetParent !== null) mt.focus({ preventScroll: true });
    }
    function setOpen(on, focusOpt) {
      on = !!on;
      if (on) buildMenu();
      menu.hidden = !on;
      wrap.classList.toggle("is-open", on);
      trigger.setAttribute("aria-expanded", String(on));
      try { window.dispatchEvent(new Event("salish:controls")); } catch (e) {}
      if (on && focusOpt) {
        var items = regionItems(), idx = focusOpt === "last" ? items.length - 1 : 0;
        if (items[idx]) items[idx].focus({ preventScroll: true });
      }
    }
    trigger.addEventListener("click", function (ev) {
      ev.stopPropagation();
      setOpen(menu.hidden, false);
    });
    trigger.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowDown") { ev.preventDefault(); setOpen(true, "first"); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); setOpen(true, "last"); }
      else if (ev.key === "Escape" && !menu.hidden) { ev.preventDefault(); ev.stopPropagation(); setOpen(false); focusRegionReturn(); }
    });
    menu.addEventListener("keydown", function (ev) {
      var items = regionItems();
      if (!items.length) return;
      var idx = items.indexOf(document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); items[(idx + 1 + items.length) % items.length].focus({ preventScroll: true }); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); items[(idx <= 0 ? items.length : idx) - 1].focus({ preventScroll: true }); }
      else if (ev.key === "Home") { ev.preventDefault(); items[0].focus({ preventScroll: true }); }
      else if (ev.key === "End") { ev.preventDefault(); items[items.length - 1].focus({ preventScroll: true }); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); setOpen(false); focusRegionReturn(); }
      else if (ev.key === "Tab") { setOpen(false); focusRegionReturn(); }
    });
    menu.addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b) return;
      ev.stopPropagation();
      setOpen(false);
      var act = b.getAttribute("data-rj"), regId = b.getAttribute("data-rj-region");
      if (act === "core") {
        if (window.SalishOverview && window.SalishOverview.isActive()) window.SalishOverview.exit("core-puget");
        var v = computeCorePugetCamera(window.innerWidth, window.innerHeight);
        map.jumpTo({ center: v.center, zoom: v.zoom });
      } else if (act === "freshwater") {
        if (window.SalishOverview && window.SalishOverview.isActive()) window.SalishOverview.exit("freshwater");
        if (window.SalishModes && typeof window.SalishModes.setActivity === "function") window.SalishModes.setActivity("rivers");
      } else if (act === "wa") {
        if (window.SalishOverview && typeof window.SalishOverview.showWashington === "function") window.SalishOverview.showWashington();
      } else if (regId && window.SalishOverview && typeof window.SalishOverview.pickRegion === "function") {
        window.SalishOverview.pickRegion(regId);
      }
      focusRegionReturn();
    });
    document.addEventListener("click", function (ev) {
      if (!menu.hidden && !wrap.contains(ev.target)) setOpen(false);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !menu.hidden) {
        setOpen(false);
        ev.stopPropagation();
        focusRegionReturn();
      }
    });
    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    document.body.appendChild(wrap);
    regionJumpApi = {
      open: function (focusOpt) { setOpen(true, focusOpt === false ? false : (focusOpt || "first")); },
      close: function () { if (!menu.hidden) setOpen(false); },
      isOpen: function () { return !menu.hidden; }
    };
  }
  // Variant 2A compact phone header Map Tools menu (<=390px only; desktop >=900px controls stay untouched).
  var mapToolsMounted = false;
  function mountMapTools() {
    if (mapToolsMounted) return;
    var toolsBtn = document.getElementById("mapToolsBtn");
    if (!toolsBtn) return;
    var toolsMenu = document.getElementById("mapToolsMenu");
    if (!toolsMenu) {
      toolsMenu = document.createElement("div");
      toolsMenu.id = "mapToolsMenu";
      toolsMenu.className = "st-mtools";
      toolsMenu.setAttribute("role", "menu");
      toolsMenu.setAttribute("aria-label", "Map tools");
      toolsMenu.hidden = true;
      var hdr = document.querySelector("header.stnav");
      if (hdr && hdr.parentNode) hdr.parentNode.insertBefore(toolsMenu, hdr.nextSibling);
      else document.body.appendChild(toolsMenu);
    }
    if (!toolsMenu.querySelector("[data-map-tool]")) {
      toolsMenu.innerHTML =
        '<button type="button" role="menuitem" data-map-tool="locate">Locate me</button>' +
        '<button type="button" role="menuitem" data-map-tool="zoom-in">Zoom in</button>' +
        '<button type="button" role="menuitem" data-map-tool="zoom-out">Zoom out</button>' +
        '<button type="button" role="menuitem" data-map-tool="info" aria-expanded="false">Map info &amp; attribution</button>' +
        '<button type="button" role="menuitem" data-map-tool="regions">Regions</button>';
    }
    mapToolsMounted = true;
    function prefersReducedMotion() {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    }
    function menuItems() {
      return Array.prototype.slice.call(toolsMenu.querySelectorAll('[role="menuitem"]:not([disabled]):not([hidden])'));
    }
    function attribEl() {
      var c = map && typeof map.getContainer === "function" ? map.getContainer() : null;
      return c ? c.querySelector(".maplibregl-ctrl-attrib") : null;
    }
    function isAttribOpen() {
      var el = attribEl();
      return !!(el && (el.classList.contains("maplibregl-compact-show") || el.hasAttribute("open")));
    }
    function syncAttribState(open) {
      var on = !!open;
      document.body.classList.toggle("map-attrib-open", on);
      var infoItem = toolsMenu.querySelector('[data-map-tool="info"]');
      if (infoItem) infoItem.setAttribute("aria-expanded", String(on));
      var el = attribEl();
      var ab = el ? el.querySelector(".maplibregl-ctrl-attrib-button") : null;
      if (ab) ab.setAttribute("aria-expanded", String(on));
      try { window.dispatchEvent(new Event("salish:controls")); } catch (e) {}
    }
    function bindAttribToggle() {
      var el = attribEl();
      if (!el || el._stMtAttribBound) return;
      el._stMtAttribBound = true;
      el.addEventListener("toggle", function () {
        if (!el.hasAttribute("open") && (el.classList.contains("maplibregl-compact-show") || document.body.classList.contains("map-attrib-open"))) {
          setAttribOpen(false, true);
        } else {
          syncAttribState(isAttribOpen());
        }
      });
    }
    function setAttribOpen(open, restoreFocus) {
      var el = attribEl();
      if (!el) return;
      bindAttribToggle();
      var on = !!open;
      el.classList.toggle("maplibregl-compact-show", on);
      if (on) el.setAttribute("open", ""); else el.removeAttribute("open");
      syncAttribState(on);
      if (on) {
        var target = el.querySelector(".maplibregl-ctrl-attrib-button") || el.querySelector("a,button");
        if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
      } else if (restoreFocus && toolsBtn.offsetParent !== null) {
        toolsBtn.focus({ preventScroll: true });
      }
    }
    function closeOtherSurfaces() {
      if (regionJumpApi && regionJumpApi.isOpen()) regionJumpApi.close();
      if (document.body.classList.contains("map-attrib-open")) setAttribOpen(false, false);
      var lp = document.getElementById("layers");
      if (lp && !lp.hidden) {
        if (window.SalishLayers && typeof window.SalishLayers.setOpen === "function") window.SalishLayers.setOpen(false, false);
        else if (typeof setLayersOpen === "function") setLayersOpen(false, false);
      }
      var wp = document.getElementById("wxPanel"), ws = document.getElementById("wxStrip");
      if (wp && !wp.hidden) {
        if (ws) ws.click(); else wp.hidden = true;
      }
      var cd = document.getElementById("card");
      if (cd && !cd.hidden && typeof closeCard === "function") closeCard({ preserveFocus: true });
      if (phone()) {
        var sh = document.getElementById("sheet");
        if (sh && typeof sheetMode === "function" && sheetMode() !== "peek" && typeof setSheet === "function") setSheet("peek");
        var rb = document.getElementById("runsBtn");
        if (rb && rb.getAttribute("aria-expanded") === "true" && window.SalishRuns && typeof window.SalishRuns.close === "function") window.SalishRuns.close();
      }
    }
    function setToolsOpen(open, opts) {
      open = !!open;
      opts = opts || {};
      if (open) {
        closeOtherSurfaces();
        syncAttribState(isAttribOpen());
      }
      var wasOpen = !toolsMenu.hidden;
      toolsMenu.hidden = !open;
      toolsBtn.setAttribute("aria-expanded", String(open));
      toolsBtn.classList.toggle("open", open);
      if (open !== wasOpen) { try { window.dispatchEvent(new Event("salish:controls")); } catch (e) {} }
      if (open && opts.focus) {
        var items = menuItems();
        var idx = opts.focus === "last" ? items.length - 1 : 0;
        if (items[idx]) items[idx].focus({ preventScroll: true });
      } else if (!open && opts.restoreFocus && toolsBtn.offsetParent !== null) {
        toolsBtn.focus({ preventScroll: true });
      }
    }
    function runTool(action) {
      if (action === "locate") {
        setToolsOpen(false, { restoreFocus: true });
        if (geolocateCtrl && typeof geolocateCtrl.trigger === "function") {
          try { geolocateCtrl.trigger(); return; } catch (e) {}
        }
        var gb = map && typeof map.getContainer === "function" ? map.getContainer().querySelector(".maplibregl-ctrl-geolocate") : null;
        if (gb) gb.click();
      } else if (action === "zoom-in") {
        setToolsOpen(false, { restoreFocus: true });
        if (map && typeof map.zoomIn === "function") map.zoomIn({ duration: prefersReducedMotion() ? 0 : 200 });
      } else if (action === "zoom-out") {
        setToolsOpen(false, { restoreFocus: true });
        if (map && typeof map.zoomOut === "function") map.zoomOut({ duration: prefersReducedMotion() ? 0 : 200 });
      } else if (action === "info") {
        var nextOpen = !isAttribOpen();
        setToolsOpen(false, { restoreFocus: !nextOpen });
        setAttribOpen(nextOpen, !nextOpen);
      } else if (action === "regions") {
        setToolsOpen(false, { restoreFocus: false });
        mountRegionJump();
        if (regionJumpApi) regionJumpApi.open("first");
      }
    }
    toolsBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      setToolsOpen(toolsMenu.hidden, { focus: false });
    });
    toolsBtn.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowDown") { ev.preventDefault(); setToolsOpen(true, { focus: "first" }); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); setToolsOpen(true, { focus: "last" }); }
      else if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        if (toolsMenu.hidden) setToolsOpen(true, { focus: "first" });
        else setToolsOpen(false, { restoreFocus: true });
      } else if (ev.key === "Escape" && !toolsMenu.hidden) {
        ev.preventDefault(); ev.stopPropagation(); setToolsOpen(false, { restoreFocus: true });
      }
    });
    toolsMenu.addEventListener("click", function (ev) {
      var item = ev.target.closest("[data-map-tool]");
      if (!item) return;
      ev.stopPropagation();
      runTool(item.getAttribute("data-map-tool"));
    });
    toolsMenu.addEventListener("keydown", function (ev) {
      var items = menuItems();
      if (!items.length) return;
      var idx = items.indexOf(document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); items[(idx + 1 + items.length) % items.length].focus({ preventScroll: true }); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); items[(idx <= 0 ? items.length : idx) - 1].focus({ preventScroll: true }); }
      else if (ev.key === "Home") { ev.preventDefault(); items[0].focus({ preventScroll: true }); }
      else if (ev.key === "End") { ev.preventDefault(); items[items.length - 1].focus({ preventScroll: true }); }
      else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); setToolsOpen(false, { restoreFocus: true }); }
      else if (ev.key === "Tab") { setToolsOpen(false, { restoreFocus: true }); }
    });
    document.addEventListener("click", function (ev) {
      if (!toolsMenu.hidden && !toolsMenu.contains(ev.target) && !toolsBtn.contains(ev.target)) {
        setToolsOpen(false, { restoreFocus: false });
      }
      if (document.body.classList.contains("map-attrib-open")) {
        var ae = attribEl();
        if (ae && !ae.contains(ev.target) && !toolsBtn.contains(ev.target) && !toolsMenu.contains(ev.target)) setAttribOpen(false, false);
      }
      if (ev.target.closest && ev.target.closest(".maplibregl-ctrl-attrib-button")) {
        var wasAttribOpen = document.body.classList.contains("map-attrib-open");
        setTimeout(function () {
          var ae = attribEl();
          if (!ae) return;
          var stillOpen = ae.tagName === "DETAILS"
            ? (ae.hasAttribute("open") && ae.classList.contains("maplibregl-compact-show"))
            : ae.classList.contains("maplibregl-compact-show");
          if (wasAttribOpen && !stillOpen) { if (isAttribOpen() || document.body.classList.contains("map-attrib-open")) setAttribOpen(false, true); return; }
          syncAttribState(isAttribOpen());
        }, 0);
      }
    });
    document.addEventListener("click", function (ev) {
      if (!toolsMenu.hidden && ev.target.closest && ev.target.closest("#layersBtn,#wxStrip,#sheetGrip,#runsBtn,#searchBtn,#gpsBtn,.zdock button,#phoneDock button")) {
        setToolsOpen(false, { restoreFocus: false });
      }
    }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      if (!toolsMenu.hidden) { ev.preventDefault(); ev.stopPropagation(); setToolsOpen(false, { restoreFocus: true }); }
      else if (document.body.classList.contains("map-attrib-open")) { ev.preventDefault(); ev.stopPropagation(); setAttribOpen(false, true); }
    });
    window.addEventListener("salish:card", function () {
      if (!toolsMenu.hidden) setToolsOpen(false, { restoreFocus: false });
      if (document.body.classList.contains("map-attrib-open")) setAttribOpen(false, false);
    });
    window.addEventListener("resize", function () {
      var wide = window.innerWidth > 390 || toolsBtn.offsetParent === null;
      if (wide && !toolsMenu.hidden) setToolsOpen(false, { restoreFocus: false });
      if (wide && document.body.classList.contains("map-attrib-open")) syncAttribState(isAttribOpen());
    });
    if (window.MutationObserver) {
      var closeIfOtherOpened = function () {
        if (toolsMenu.hidden) return;
        var lp = document.getElementById("layers"), wp = document.getElementById("wxPanel"), cd = document.getElementById("card"), sh = document.getElementById("sheet");
        var otherOpen = (lp && !lp.hidden) || (wp && !wp.hidden) || (cd && cd.classList.contains("open")) || (phone() && sh && (sh.classList.contains("half") || sh.classList.contains("open")));
        if (otherOpen) setToolsOpen(false, { restoreFocus: false });
      };
      var watchSurface = function (id) {
        var el = document.getElementById(id);
        if (el && !el._stMtWatched) { el._stMtWatched = true; new MutationObserver(closeIfOtherOpened).observe(el, { attributes: true, attributeFilter: ["hidden", "class"] }); }
      };
      ["layers", "wxPanel", "card", "sheet"].forEach(watchSurface);
      window.addEventListener("salish:ready", function () { ["layers", "wxPanel", "card", "sheet"].forEach(watchSurface); });
    }
    bindAttribToggle();
    window.SalishMapTools = {
      open: function (focus) { setToolsOpen(true, { focus: focus || false }); },
      close: function (restoreFocus) { setToolsOpen(false, { restoreFocus: !!restoreFocus }); },
      toggle: function () { setToolsOpen(toolsMenu.hidden, { focus: false }); },
      isOpen: function () { return !toolsMenu.hidden; }
    };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountMapTools);
  else setTimeout(mountMapTools, 0);
  window.SalishChart = {
    CORE_PUGET_BOUNDS: CORE_PUGET_BOUNDS,
    CORE_PUGET_MIN_ZOOM: CORE_PUGET_MIN_ZOOM,
    CORE_PUGET_MAX_ZOOM: CORE_PUGET_MAX_ZOOM,
    computeCorePugetCamera: computeCorePugetCamera,
    selectHole: setSelectedHole,
    setPlaceNamesVisible: setPlaceNamesVisible,
    setShoreAccessVisible: setShoreAccessVisible,
    refreshLegend: renderDepthLegend
  };

  // Fallback for any missing sprite symbol so MapLibre logs zero console warnings.
  map.on("styleimagemissing", function (e) {
    if (e && e.id && !map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  var roadsBoxInit = document.querySelector('input[data-layer="roads"]');
  if (roadsBoxInit) roadsBoxInit.checked = roadsOn;
  var depthAddedToMap = false;
  var PMTILES_SRC = "./vendor/pmtiles.js";
  var PMTILES_RE = /(?:^|\/)vendor\/pmtiles\.js(?:$|\?)/;
  var pmState = {
    inFlight: null,
    attempts: 0,
    maxAttempts: 2,
    wanted: false,
    loaderSeen: false,
    guardInstalled: false,
    guardReleased: false,
    releaseGuard: function () {}
  };
  function pmDiag() {
    if (!window.__stPmtilesDiag) {
      window.__stPmtilesDiag = {
        earlyScriptInjected: 0,
        earlyEventDispatched: 0,
        lateDuplicateBlocked: 0,
        retries: 0,
        guardReleased: false
      };
    }
    return window.__stPmtilesDiag;
  }
  function readSavedLayersEarly() {
    try {
      var raw = localStorage.getItem("st-layers-v1");
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch (e) { return null; }
  }
  function wantsDepthEarly(syncBoxes) {
    var dbox = document.querySelector('input[data-layer="depth"]');
    var bbox = document.querySelector('input[data-layer="bands"]');
    var mode = window.SalishModes && window.SalishModes.get ? window.SalishModes.get() : null;
    var preset = mode && (mode.activity !== "all" || mode.water || mode.access) && window.SalishModes.layersFor
      ? window.SalishModes.layersFor(mode.activity, mode.water, mode.access) : null;
    if (preset && preset.depth === false) return false;
    var saved = readSavedLayersEarly();
    if (!preset && saved && saved.depth === false) {
      if (syncBoxes && dbox) dbox.checked = false;
      if (syncBoxes && bbox && saved.bands === false) bbox.checked = false;
      return !!(bbox && bbox.checked && saved.bands !== false);
    }
    return !!((dbox && dbox.checked) || (bbox && bbox.checked));
  }
  function firePmtilesReadyOnce() {
    if (window.__stPmtilesReadyOnce || !depthAddedToMap || !window.pmtiles) return false;
    window.__stPmtilesReadyOnce = true;
    pmDiag().earlyEventDispatched += 1;
    try { window.dispatchEvent(new Event("salish:pmtiles")); } catch (e) {}
    return true;
  }
  function findLivePmtilesScript() {
    if (!document.querySelectorAll) return null;
    var nodes = document.querySelectorAll("script[src]");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || n.__stPmFailed) continue;
      var src = String((n.getAttribute && n.getAttribute("src")) || n.src || "");
      if (PMTILES_RE.test(src)) return n;
    }
    return null;
  }
  function watchPmtilesScript(node) {
    if (!node || node.__stPmWatched) return;
    node.__stPmWatched = true;
    pmState.inFlight = node;
    window.__stPmtilesPreloading = true;
    var settled = false;
    function onLoad() {
      if (settled) return;
      settled = true;
      if (pmState.inFlight === node) pmState.inFlight = null;
      window.__stPmtilesPreloading = false;
      firePmtilesReadyOnce();
    }
    function onError() {
      if (settled) return;
      settled = true;
      node.__stPmFailed = true;
      if (pmState.inFlight === node) pmState.inFlight = null;
      window.__stPmtilesPreloading = false;
      if (!window.pmtiles && pmState.wanted && pmState.attempts < pmState.maxAttempts) {
        pmDiag().retries += 1;
        startPmtilesScript();
      }
    }
    if (typeof node.addEventListener === "function") {
      node.addEventListener("load", onLoad);
      node.addEventListener("error", onError);
    } else {
      var prevErr = node.onerror;
      node.onload = onLoad;
      node.onerror = function () { if (typeof prevErr === "function") prevErr.apply(this, arguments); onError(); };
    }
  }
  function installPmtilesAppendGuard() {
    if (pmState.guardInstalled || pmState.guardReleased || !document.body) return;
    pmState.guardInstalled = true;
    var body = document.body;
    var origAppend = body.appendChild.bind(body);
    pmState.releaseGuard = function () {
      if (pmState.guardReleased) return;
      pmState.guardReleased = true;
      try { delete body.appendChild; } catch (e) {}
      if (typeof body.appendChild !== "function") body.appendChild = origAppend;
      pmDiag().guardReleased = true;
    };
    body.appendChild = function (node) {
      try {
        var isPm = !pmState.guardReleased && node && node.tagName === "SCRIPT" &&
          PMTILES_RE.test(String((node.getAttribute && node.getAttribute("src")) || node.src || ""));
        if (isPm) {
          pmState.loaderSeen = true;
          if (window.pmtiles) {
            pmDiag().lateDuplicateBlocked += 1;
            pmState.releaseGuard();
            firePmtilesReadyOnce();
            return node;
          }
          if (pmState.inFlight || pmState.attempts >= pmState.maxAttempts) {
            pmDiag().lateDuplicateBlocked += 1;
            pmState.releaseGuard();
            if (pmState.inFlight) pmState.wanted = true;
            return node;
          }
          pmState.attempts += 1;
          pmState.releaseGuard();
          // Route ready solely through firePmtilesReadyOnce so loader-first cannot emit
          // a premature salish:pmtiles before SalishDepth.add(map) or duplicate it after.
          node.onload = null;
          watchPmtilesScript(node);
          return origAppend(node);
        }
      } catch (e) {}
      return origAppend(node);
    };
  }
  function startPmtilesScript() {
    if (window.pmtiles || pmState.inFlight || pmState.attempts >= pmState.maxAttempts) return false;
    installPmtilesAppendGuard();
    pmState.attempts += 1;
    pmDiag().earlyScriptInjected += 1;
    var s = document.createElement("script");
    s.src = PMTILES_SRC;
    s.async = true;
    watchPmtilesScript(s);
    (document.head || document.documentElement).appendChild(s);
    return true;
  }
  function bootPmtilesEarly(force) {
    if (!pmState) return;
    installPmtilesAppendGuard();
    if (!force && !wantsDepthEarly(false)) return;
    pmState.wanted = true;
    if (window.pmtiles) { firePmtilesReadyOnce(); return; }
    if (pmState.inFlight) return;
    var existing = findLivePmtilesScript();
    if (existing) {
      if (pmState.attempts === 0) pmState.attempts = 1;
      existing.onload = null;
      watchPmtilesScript(existing);
      return;
    }
    startPmtilesScript();
  }
  installPmtilesAppendGuard();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { bootPmtilesEarly(false); }, { once: true });
  }
  function mountMap() {
    if (mapBooted) return;
    mapBooted = true;
    var sp31Start = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    // SPEED-31: Nonblocking style.load handoff — unlock base, pan, search, and pins immediately
    // before scheduling secondary overlays and chrome on subsequent frames (100% visual parity).
    var omt = map.getSource("openmaptiles");
    if (omt && omt.tiles && omt.tiles.length) landTileTpl = omt.tiles[0];
    window.SalishEngineReady = true;
    var state = window.SalishStart && window.SalishStart.engine(map);
    if (state) {
      var deadline = setTimeout(function () { if (!tilesSeen) state(true); }, 1200);
      function working() {
        if (window.SalishLand) window.SalishLand.ready(map);
        clearTimeout(deadline); tilesSeen = true; state(false);
      }
      map.on("sourcedata", function (e) {
        if (e.sourceId !== "openmaptiles") return;
        var source = map.getSource("openmaptiles");
        if (source && source.tiles && source.tiles.length) landTileTpl = source.tiles[0];
        if (e.tile && e.tile.state === "loaded") working();
      });
      if (tilesSeen) working();
      else if (tileFailure) state(true);
    }
    if (!window.SalishReady) {
      window.SalishReady = true;
      window.dispatchEvent(new Event("salish:ready"));
    }
    window.dispatchEvent(new Event("salish:engine"));
    var sp31Handoff = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    window.__salishSpeed31 = {
      tMountStart: +sp31Start.toFixed(2),
      tHandoffDone: +sp31Handoff.toFixed(2),
      handoffSyncMs: +(sp31Handoff - sp31Start).toFixed(2),
      tOverlaysDone: null
    };

    var deferFrame = typeof requestAnimationFrame === "function"
      ? function (fn) { requestAnimationFrame(function () { setTimeout(fn, 0); }); }
      : function (fn) { setTimeout(fn, 0); };

    deferFrame(function mountDeferredOverlays() {
      var scheduleDepth = function () {
        if (!window.SalishDepth || depthAddedToMap) return;
        var wantDepth = wantsDepthEarly(true);
        depthAddedToMap = true;
        window.SalishDepth.add(map);
        if (wantDepth) {
          bootPmtilesEarly();
          firePmtilesReadyOnce();
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { deferFrame(scheduleDepth); }, { once: true });
      } else {
        scheduleDepth();
      }
      addCoastPorts();
      if (tripPoints) {
        tripPoints.mount(map, function (html, point, extra) {
          openCard(html, [point.lon, point.lat], {
            isMarine: false,
            preserveCamera: true,
            lakeTripId: point.id,
            lakePlaceCtx: extra && extra.placeCtx,
            fromPop: !!(extra && extra.fromPop)
          });
        });
        var savedLakeId = null;
        try { savedLakeId = history.state && typeof history.state.stLakeTrip === "string" ? history.state.stLakeTrip : null; } catch (e) {}
        if (savedLakeId && tripPoints.find(savedLakeId) && !activeCardRef &&
            !(opening && (!intent.current(opening) || opening.request))) {
          tripPoints.open(savedLakeId, { preserveCamera: !!camera });
        } else if (openingLake && !openingLake.cancelled() && !activeCardRef &&
            !(opening && (!intent.current(opening) || opening.request))) {
          tripPoints.open(openingLake.id, { preserveCamera: !!camera });
        }
      }
      if (window.SalishLand) window.SalishLand.start(map);
      // Only mount opt-in raster sources if already checked or ?raster=1; default boot stays minimal & fast.
      var satRadio = document.querySelector('input[name="base"][value="sat"]');
      var rasterBox = document.querySelector('input[data-layer="rasterBase"]');
      satOn = RASTER_PARAM || !!(satRadio && satRadio.checked) || !!(rasterBox && rasterBox.checked);
      basemapMode = satOn ? "raster" : "vector";
      if (satOn) ensureSat();
      if (rasterBox) rasterBox.checked = satOn;
      var chartBox = document.querySelector('input[data-layer="chart"]');
      if (chartBox && chartBox.checked) ensureChart();
      var placeNamesBox = document.querySelector('input[data-layer="placeNames"]');
      if (placeNamesBox && !placeNamesBox.checked) setPlaceNamesVisible(false);
      // Roads stay ON by default (DESIGN.md §25.1) on the existing openmaptiles source (0 extra sources);
      // defer layer attach until after first idle when on map base to keep TTI fast.
      if (roadsOn) {
        if (satOn) setRoadsVisible(true, false);
        else if (window.requestIdleCallback) window.requestIdleCallback(function () { if (roadsOn) setRoadsVisible(true, false); }, { timeout: 600 });
        else setTimeout(function () { if (roadsOn) setRoadsVisible(true, false); }, 150);
      }
      // Depth mount & early PMTiles bootstrap scheduled above via scheduleDepth after first interactive frame.
      syncWaterMask();
      applyUnifiedMarkerStyles(true);
      mountRegionJump();
      mountMapTools();
      mountTimeScrubber();
      renderDepthLegend();
      map.on("sourcedata", function (e) {
        if (!e || !e.sourceId) return;
        if (e.sourceId === "hs-pts" || e.sourceId === "pl-launch" || e.sourceId === "pl-pier" || e.sourceId === "pl-beach") {
          applyUnifiedMarkerStyles(false);
        }
        if (e.sourceId === "sat" && e.tile && e.tile.state === "errored" && basemapMode === "raster" && window.SalishStart) {
          // Offline/error fallback keeps vector water/land underneath visible cleanly.
          try { map.setLayoutProperty("water", "visibility", "visible"); } catch (err) {}
        }
      });
      window.addEventListener("salish:theme", function () { applyUnifiedMarkerStyles(true); renderDepthLegend(); });
      window.addEventListener("salish:depth-legend", renderDepthLegend);
      window.addEventListener("salish:timechange", function () {
        if (typeof showMoon === "function") showMoon();
        if (predData) {
          Object.keys(currentEls).forEach(paintMarker);
          paintHome();
          refreshCurrentCard();
        }
      });
      if (window.__salishSpeed31) {
        var sp31Done = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
        window.__salishSpeed31.tOverlaysDone = +sp31Done.toFixed(2);
      }
    });
  }
  var tileFailure = false, tilesSeen = false;
  map.on("error", function (e) {
    if (e.sourceId === "openmaptiles") tileFailure = true;
  });
  map.once("style.load", mountMap);
  map.once("load", mountMap);

  // ---- layers panel (DESIGN.md §25.2: desktop open by default with all groups expanded; phone closed; remembered state; Clear all) ----
  var earlyPanels = window.takeSalishPanels && window.takeSalishPanels();
  var btn = document.getElementById("layersBtn"), panel = document.getElementById("layers");
  var layersClose = document.getElementById("layersClose"), layersClear = document.getElementById("layersClear"), lyWxBtn = document.getElementById("lyWxBtn");
  var layersCountEl = document.getElementById("layersCount");
  var LAYERS_OPEN_KEY = "st_layers_v2", LAYERS_STATE_KEY = "st-layers-v1";
  var DEFAULT_ON = { depth: 1, currents: 1, roads: 1, maLayer: 1, hsLayer: 1, launch: 1, pier: 1, beach: 1, wLayer: 1, stLayer: 1, wind: 1, wpLayer: 1, spNow: 1, placeNames: 1, shoreAccess: 1 };
  var layersReturnAfterCard = false, restoringLayers = false;
  function lsGetSafe(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSetSafe(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function layerKeyOf(el) { return el.id || el.getAttribute("data-layer") || el.getAttribute("data-place") || ""; }
  function saveLayerToggles(changedEl) {
    if (restoringLayers || window.__stMA || !panel) return;
    // Keep preferences for add-ons whose switches have not mounted yet,
    // and merge only the changed control so preset states are never snapshotted.
    var state = savedLayers() || {};
    if (changedEl) {
      if (changedEl.tagName !== "INPUT" || changedEl.disabled) return;
      if (changedEl.type === "checkbox") {
        var ck = layerKeyOf(changedEl);
        if (!ck) return;
        state[ck] = !!changedEl.checked;
      } else if (changedEl.name === "base") {
        state._base = changedEl.value === "sat" && changedEl.checked ? "sat" : "map";
      } else {
        return;
      }
    } else {
      panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
        var k = layerKeyOf(c);
        if (k && !c.disabled) state[k] = !!c.checked;
      });
      var sat = panel.querySelector('input[name="base"][value="sat"]');
      state._base = sat && sat.checked ? "sat" : "map";
    }
    if (!(Object.prototype.hasOwnProperty.call(state, "stLayer") && typeof state.stLayer === "boolean") &&
      window.SalishStocking && window.SalishStocking.hasExplicitIntent &&
      window.SalishStocking.hasExplicitIntent() && window.SalishStocking.getAvailability) {
      var stEl = document.getElementById("stLayer"), stInfo = window.SalishStocking.getAvailability();
      if (stEl && stEl.disabled && stInfo && stInfo.desired === false && stInfo.state !== "pending" && stInfo.deliberate !== false) state.stLayer = false;
    }
    lsSetSafe(LAYERS_STATE_KEY, JSON.stringify(state));
  }
  function savedLayers() {
    try {
      var s = JSON.parse(lsGetSafe(LAYERS_STATE_KEY));
      return s && typeof s === "object" && !Array.isArray(s) ? s : null;
    } catch (e) { return null; }
  }
  function restoreLayerToggles() {
    if (!panel) return;
    var scope = arguments[0], root = scope && scope.querySelectorAll ? scope : panel;
    var state = savedLayers();
    if (!state) return;
    var mode = window.SalishModes && window.SalishModes.get ? window.SalishModes.get() : null;
    var preset = mode && (mode.activity !== "all" || mode.water || mode.access) && window.SalishModes.layersFor
      ? window.SalishModes.layersFor(mode.activity, mode.water, mode.access) : null;
    restoringLayers = true;
    try {
      if (!scope && Object.prototype.hasOwnProperty.call(state, "_base") && (state._base === "sat" || state._base === "map")) {
        var r = panel.querySelector('input[name="base"][value="' + state._base + '"]');
        if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      root.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
        var k = layerKeyOf(c);
        if (preset && (Object.prototype.hasOwnProperty.call(preset, k) || (k === "bands" && !preset.depth))) return;
        if (k === "stLayer" && window.SalishStocking && window.SalishStocking.syncControl) {
          var keepExplicit = !!(window.SalishStocking.hasExplicitIntent && window.SalishStocking.hasExplicitIntent());
          if (!keepExplicit && Object.prototype.hasOwnProperty.call(state, k) && typeof state[k] === "boolean" && window.SalishStocking.setDesired) {
            window.SalishStocking.setDesired(!!state[k], { fromRestore: true });
          }
          window.SalishStocking.syncControl(c);
          return;
        }
        if (c.disabled) return;
        if (k && Object.prototype.hasOwnProperty.call(state, k) && typeof state[k] === "boolean" && c.checked !== state[k]) {
          c.checked = state[k];
          c.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
    } finally {
      restoringLayers = false;
    }
    updateLayersBadge();
  }
  function syncBelowWx() {
    var ws = document.getElementById("wxStrip");
    if (ws && !ws.hidden) {
      if (!ws._stWatched) {
        ws._stWatched = true;
        if (window.ResizeObserver) new ResizeObserver(syncBelowWx).observe(ws);
        if (window.MutationObserver) new MutationObserver(syncBelowWx).observe(ws, { attributes: true, childList: true, subtree: true });
      }
      var bot = ws.getBoundingClientRect().bottom;
      if (bot > 48) {
        document.documentElement.style.setProperty("--below-wx", Math.round(bot + 8) + "px");
        return;
      }
    }
    document.documentElement.style.removeProperty("--below-wx");
  }
  window.addEventListener("load", syncBelowWx);
  window.addEventListener("resize", syncBelowWx);
  window.addEventListener("salish:ready", syncBelowWx);
  setTimeout(syncBelowWx, 400);
  function setLayersOpen(open, persist) {
    if (!panel || !btn) return;
    open = !!open;
    if (open) {
      var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
      if (ws && wp && !wp.hidden) ws.click();
      // One panel per side: opening Layers replaces an open Recon card (and on phone collapses Fish sheet).
      if (card && !card.hidden) { layersReturnAfterCard = false; closeCard(); }
      if (phone() && sheet) setSheet("peek");
      // Desktop 60% map rule: if opening right panel with left drawer open leaves < 60% map, collapse left drawer.
      if (!phone() && deskHotOpen && bothPanelsUnder60(defaultCardW())) setDeskHot(false);
      syncBelowWx();
    }
    panel.hidden = !open;
    document.body.classList.toggle("layers-open", open);
    btn.setAttribute("aria-expanded", String(open));
    syncPhoneDock();
    if (persist !== false && !phone()) lsSetSafe(LAYERS_OPEN_KEY, open ? "1" : "0");
    if (open && persist !== false) {
      var first = panel.querySelector("button, input");
      if (first && first.focus) first.focus({ preventScroll: true });
    }
  }
  function updateLayersBadge() {
    if (!panel || !layersCountEl) return;
    var n = 0;
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
      if (c.checked && !c.disabled) n++;
    });
    var sat = panel.querySelector('input[name="base"][value="sat"]');
    if (sat && sat.checked) n++;
    layersCountEl.hidden = false;
    layersCountEl.textContent = "(" + n + ")";
    btn.setAttribute("aria-label", "Map layers, " + n + " active");
  }
  btn.addEventListener("click", function () { setLayersOpen(panel.hidden, true); });
  if (layersClose) layersClose.addEventListener("click", function () { setLayersOpen(false, true); btn.focus({ preventScroll: true }); });
  if (layersClear) layersClear.addEventListener("click", function () {
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
      var k = layerKeyOf(c);
      var want = !!DEFAULT_ON[k];
      if (k === "stLayer" && window.SalishStocking && window.SalishStocking.syncControl) {
        if (window.SalishStocking.setDesired) window.SalishStocking.setDesired(want);
        window.SalishStocking.syncControl(c);
        return;
      }
      if (c.disabled) return;
      if (c.checked !== want) { c.checked = want; c.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    var mapRadio = panel.querySelector('input[name="base"][value="map"]');
    if (mapRadio && !mapRadio.checked) { mapRadio.checked = true; mapRadio.dispatchEvent(new Event("change", { bubbles: true })); }
    saveLayerToggles();
    updateLayersBadge();
    var statusEl = document.getElementById("layersStatus");
    if (statusEl) {
      if (statusEl._stTimer != null && typeof clearTimeout === "function") { clearTimeout(statusEl._stTimer); statusEl._stTimer = null; }
      statusEl.hidden = false;
      statusEl.textContent = "";
      statusEl.textContent = "Layers reset to default";
      if (typeof setTimeout === "function") {
        statusEl._stTimer = setTimeout(function () { statusEl._stTimer = null; statusEl.hidden = true; statusEl.textContent = ""; }, 4500);
      }
    }
  });
  var lyShowWaBtn = document.getElementById("lyShowWaBtn");
  if (lyShowWaBtn) lyShowWaBtn.addEventListener("click", function () {
    if (window.SalishOverview && typeof window.SalishOverview.showWashington === "function") {
      window.SalishOverview.showWashington();
    }
  });
  if (lyWxBtn) lyWxBtn.addEventListener("click", function () {
    setLayersOpen(false, false);
    var ws = document.getElementById("wxStrip");
    if (ws) ws.click();
  });
  panel.addEventListener("change", function (e) { saveLayerToggles(e && e.target); updateLayersBadge(); });
  window.addEventListener("load", function () {
    restoreLayerToggles();
    updateLayersBadge();
    // Keep the map clear on entry. A visitor may have opened Layers during boot.
  });
  if (window.MutationObserver) new MutationObserver(updateLayersBadge).observe(panel,
    { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  updateLayersBadge();
  document.querySelectorAll('input[name="base"]').forEach(function (r) {
    r.addEventListener("change", function () {
      satOn = r.value === "sat" && r.checked;
      if (satOn) ensureSat();
      if (map.getLayer("sat")) map.setLayoutProperty("sat", "visibility", satOn ? "visible" : "none");
      if (satOn && roadsOn && !roadsAdded) setRoadsVisible(true, false);
      else applyMapTheme(theme);
      syncWaterMask();
    });
  });
  document.querySelectorAll("input[data-layer]").forEach(function (c) {
    c.addEventListener("change", function () {
      var id = c.getAttribute("data-layer");
      if (id === "bands") { if (c.checked && !window.pmtiles) bootPmtilesEarly(true); if (window.SalishDepth) window.SalishDepth.setVisible(c.checked); syncWaterMask(); renderDepthLegend(); return; }
      if (id === "depth") { if (c.checked && !window.pmtiles) bootPmtilesEarly(true); if (window.SalishDepth && window.SalishDepth.setDepth) window.SalishDepth.setDepth(c.checked); syncWaterMask(); renderDepthLegend(); return; }
      if (id === "roads") { setRoadsVisible(c.checked, !restoringLayers && !window.__stMA); return; }
      if (id === "placeNames") { setPlaceNamesVisible(c.checked); return; }
      if (id === "shoreAccess") { if (!window.__stMA) setShoreAccessVisible(c.checked); return; }
      if (id === "rasterBase") { setBasemapMode(c.checked ? "raster" : "vector", !restoringLayers && !window.__stMA); return; }
      if (id === "chart") {
        if (c.checked) ensureChart();
        if (map.getLayer("chart")) map.setLayoutProperty("chart", "visibility", c.checked ? "visible" : "none");
        syncWaterMask();
        return;
      }
      setGroup(id, c.checked);
    });
  });
  window.SalishLayers = {
    mount: function (groupId, el) {
      var aliasMap = { map: "advanced", depth: "water", places: "access", water: "conditions" };
      var target = panel && (panel.querySelector('[data-group="' + groupId + '"] .ly-list') ||
        (aliasMap[groupId] && panel.querySelector('[data-group="' + aliasMap[groupId] + '"] .ly-list')) ||
        panel.querySelector('[data-group="advanced"] .ly-list'));
      if (target && el) { target.appendChild(el); restoreLayerToggles(el); updateLayersBadge(); return true; }
      return false;
    },
    setOpen: setLayersOpen,
    isOpen: function () { return !!(panel && !panel.hidden); }
  };

  // ---- spot card ----
  var card = document.getElementById("card"), sheet = document.getElementById("sheet");

  // ---- bottom sheet (phones): rests as a peek ("What's hot" + day picker),
  // tap the grip or drag up to open, drag down to close.
  // Desktop Map Mode: the same sheet starts collapsed to a launcher + species pills.
  var grip = document.getElementById("sheetGrip"), sheetDrag = null, sheetMoved = false;
  var hotToggle = document.getElementById("hotToggle"), deskHotOpen = false;
  function phone() { return window.innerWidth < 900; }
  function drawerPx() {
    var saved = readPanelWidths().sheet;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return 392;
  }
  function rightPanelPx(overrideW) {
    if (overrideW) return overrideW;
    if (card && !card.hidden) return card.offsetWidth || activeCardW();
    if (panel && !panel.hidden) return panel.offsetWidth || activeLayersW();
    return defaultCardW();
  }
  function bothPanelsUnder60(overrideRightW) {
    return !phone() && (window.innerWidth - drawerPx() - rightPanelPx(overrideRightW)) / window.innerWidth < 0.60;
  }
  function peekPx() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sheet-peek")) || parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--peek")) || 88; }
  function dockPx() { return (phone() && dock && dock.offsetHeight) ? dock.offsetHeight : (phone() ? 52 : 0); }
  function syncPhonePeek() {
    if (!phone()) return;
    var d = dockPx();
    var lift = peekPx() + d + 4;
    if (card && !card.hidden) {
      var m = snapMetrics();
      lift = (m[cardSnap] || m.half) + d + 6;
    } else if (sheet && sheetMode() === "half") {
      lift = Math.round(sheet.offsetHeight * 0.52) + d + 4;
    }
    document.documentElement.style.setProperty("--peek", lift + "px");
  }
  function setDeskHot(open) {
    deskHotOpen = !!open;
    if (!sheet) return;
    var desk = !phone();
    // Desktop 60% map rule: if left drawer + right panel leave < 60% map, collapse the right panel to its rail.
    if (desk && deskHotOpen && ((card && !card.hidden) || (panel && !panel.hidden)) && bothPanelsUnder60()) {
      layersReturnAfterCard = false;
      if (card && !card.hidden) closeCard();
      if (panel && !panel.hidden) setLayersOpen(false, false);
    }
    sheet.classList.toggle("desk-collapsed", desk && !deskHotOpen);
    sheet.classList.toggle("desk-open", desk && deskHotOpen);
    document.body.classList.toggle("hot-open", desk && deskHotOpen);
    if (hotToggle) {
      hotToggle.hidden = !desk;
      hotToggle.setAttribute("aria-expanded", String(desk && deskHotOpen));
      // Typical runs for the month, from the run calendar and past reports: not a claim about today's fishing (AO-035).
      var hotName = "Typical " + new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "long" }) + " runs & patterns";
      hotToggle.setAttribute("aria-label", (deskHotOpen ? "Hide " : "Show ") + hotName);
      var lab = hotToggle.querySelector("span");
      if (lab) lab.textContent = deskHotOpen ? "Hide typical runs" : hotName;
    }
    if (desk && deskHotOpen) {
      sheet.scrollTop = 0;
      requestAnimationFrame(redrawTideCharts);
    }
  }
  function sheetMode() {
    if (!sheet) return "peek";
    return sheet.classList.contains("open") ? "full" : sheet.classList.contains("half") ? "half" : "peek";
  }
  function setSheet(state) {
    if (!sheet) return;
    var mode = state === true ? "full" : state === false ? "peek" : (state || "peek");
    if (!phone()) { setDeskHot(mode !== "peek"); return; }
    if (mode !== "peek") {
      if (panel && !panel.hidden) setLayersOpen(false, false);
      if (card && !card.hidden) closeCard();
      var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
      if (ws && wp && !wp.hidden) ws.click();
    }
    sheet.classList.toggle("half", mode === "half");
    sheet.classList.toggle("open", mode === "full");
    sheet.style.transform = "";
    if (mode === "peek") sheet.scrollTop = 0;
    if (grip) {
      grip.setAttribute("aria-expanded", String(mode !== "peek"));
      grip.setAttribute("aria-label", mode === "full" ? "Collapse sheet" : mode === "half" ? "Expand sheet" : "Show more");
    }
    syncPhonePeek();
  }
  // Peek = the slim grip, the verdict line (verdict.js) and ONE row (the activity pills in .sheet-head), plus discover.js's
  // one-line empty-state hint (.de) when visible so it is never clipped. On a phone too short for all of it the 24 % cap still yields
  // to the header's own content up to 160 px (there the chips sit under the dock instead): never a half-cut row.
  function measurePeek() {
    if (!sheet || !phone()) return;
    var head = sheet.querySelector(".sheet-head"), r = sheet.getBoundingClientRect();
    var hint = head && head.nextElementSibling && head.nextElementSibling.classList.contains("de") && !head.nextElementSibling.hidden ? head.nextElementSibling : null;
    var want = head ? (hint || head).getBoundingClientRect().bottom - r.top + sheet.scrollTop + 4 : 112;
    var maxFor60 = Math.max(72, Math.floor(window.innerHeight * 0.40 - 96));
    var cap = window.innerHeight <= 500 ? Math.min(112, window.innerHeight * 0.30) : Math.min(maxFor60, Math.max(112, want));
    var compact = matchMedia("(max-width:500px) and (min-height:501px)").matches;
    var px = compact ? Math.min(112, maxFor60) : Math.round(Math.max(72, Math.min(cap, Math.max(112, want))));
    document.documentElement.style.setProperty("--sheet-peek", px + "px");
    syncPhonePeek();
  }
  if (sheet) {
    if (grip) grip.addEventListener("click", function () {
      if (sheetMoved) { sheetMoved = false; return; }
      var m = sheetMode();
      setSheet(m === "peek" ? "half" : m === "half" ? "full" : "peek");
    });
    sheet.addEventListener("pointerdown", function (e) {
      if (!phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      var onGrip = !!e.target.closest(".grip"), m = sheetMode();
      if (!onGrip && (m !== "peek" || e.target.closest("input,select,textarea"))) return;
      var h = sheet.offsetHeight, peek = peekPx(), max = h - peek;
      var base = m === "full" ? 0 : m === "half" ? Math.round(h - Math.min(h - 44, window.innerHeight * 0.56)) : max;
      sheetDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: m, h: h, peek: peek, base: base, on: false, dy: 0 };
    });
    window.addEventListener("pointermove", function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      var dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(e.clientX - d.x)) return;
        d.on = true; sheet.classList.add("dragging");
      }
      var max = d.h - d.peek, y = Math.max(0, Math.min(max, d.base + dy));
      d.dy = dy;
      sheet.style.transform = "translateY(" + y + "px)";
    });
    var endDrag = function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      sheetDrag = null;
      if (!d.on) return;
      sheet.classList.remove("dragging");
      sheetMoved = true; setTimeout(function () { sheetMoved = false; }, 0);
      var max = d.h - d.peek, halfY = Math.round(d.h - Math.min(d.h - 44, window.innerHeight * 0.56)), y = d.base + d.dy;
      if (d.dy < -40) setSheet(d.mode === "peek" ? "half" : "full");
      else if (d.dy > 40) setSheet(d.mode === "full" ? "half" : "peek");
      else setSheet(y < halfY * 0.5 ? "full" : y < (halfY + max) * 0.5 ? "half" : "peek");
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    sheet.addEventListener("click", function (e) { if (sheetMoved && !e.target.closest(".grip")) { e.stopPropagation(); e.preventDefault(); } }, true);
    window.addEventListener("resize", function () { measurePeek(); setDeskHot(deskHotOpen); if (phone() && card && !card.hidden) applyPhoneSnap(cardSnap); });
    window.addEventListener("orientationchange", function () { setTimeout(function () { measurePeek(); if (phone() && card && !card.hidden) applyPhoneSnap(cardSnap); }, 80); });
    window.addEventListener("load", measurePeek);
    if (hotToggle) hotToggle.addEventListener("click", function () { setDeskHot(!deskHotOpen); });
    setDeskHot(false);
    window.addEventListener("salish:time", function () { requestAnimationFrame(measurePeek); });
    if (window.ResizeObserver) new ResizeObserver(function () { measurePeek(); }).observe(sheet);
    if (window.MutationObserver) new MutationObserver(function () { requestAnimationFrame(measurePeek); }).observe(sheet, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
    requestAnimationFrame(measurePeek);
  }
  window.SalishSheet = { open: function (m) { setSheet(m || "full"); }, half: function () { setSheet("half"); }, close: function () { setSheet("peek"); }, isOpen: function () { return !!(sheet && (phone() ? sheetMode() !== "peek" : deskHotOpen)); }, measure: measurePeek };

  // Phone thumb dock (hidden on desktop >=900 px via CSS)
  var dock = null;
  function syncPhoneDock() {
    if (!dock) return;
    var lb = dock.querySelector('[data-dock="layers"]');
    if (lb && panel) lb.setAttribute("aria-expanded", String(!panel.hidden));
  }
  (function initPhoneChrome() {
    dock = document.createElement("nav");
    dock.id = "phoneDock"; dock.className = "phone-dock"; dock.setAttribute("aria-label", "Quick actions");
    dock.innerHTML =
      '<button type="button" data-dock="search" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Search</span></button>' +
      '<button type="button" data-dock="fish" aria-label="Fish and species guide"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.5 6 12l-3 3.5M6 12c2.5-4 6.5-5.5 10.5-4.5 2 .5 3.5 2 4.5 4.5-1 2.5-2.5 4-4.5 4.5-4 1-8-.5-10.5-4.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16.5" cy="11" r="1.2" fill="currentColor"/></svg><span>Fish guide</span></button>' +
      '<button type="button" data-dock="runs" aria-label="Run calendar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 3v4M8 3v4M3 10h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Runs</span></button>' +
      '<button type="button" data-dock="layers" aria-label="Layers" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" fill="currentColor" opacity=".9"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Layers</span></button>';
    dock.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-dock]"); if (!b) return;
      var k = b.getAttribute("data-dock");
      if (k === "layers") { setLayersOpen(panel.hidden, false); return; }
      if (panel && !panel.hidden) setLayersOpen(false, false);
      if (card && !card.hidden) closeCard();
      setSheet("peek");
      if (k === "search") { if (window.SalishSearch) window.SalishSearch.open(); else { var br = document.querySelector(".brand.ds-open"); if (br) br.click(); } }
      else if (k === "fish") { var fb = document.getElementById("fishBtn"); if (fb) fb.click(); }
      else if (k === "runs") { var rb = document.querySelector(".rc-btn"); if (rb) rb.click(); }
    });
    document.body.appendChild(dock);
  })();

  // Adopt a pre-engine gesture once, after both sets of handlers and the dock exist.
  if (earlyPanels && earlyPanels.layers) setLayersOpen(true, false);
  else if (earlyPanels && earlyPanels.mode !== "peek") setSheet(earlyPanels.mode);

  // ---- desktop resizable side panels (Issue #64: runs, Fish drawer, Recon card, Layers) ----
  // Coordinates CSS width variables (--drawer-w, --layers-w, --card-w, --runs-w)
  // so dragging overrides the clamp() default and double-click resets back to clamp().
  var PANEL_W_KEY = "st_panel_w_v1";
  var PANEL_MIN_W = 320;
  var PANEL_SPEC = {
    sheet: { cssVar: "--drawer-w", edge: "right" },
    card: { cssVar: "--card-w", edge: "left" },
    layers: { cssVar: "--layers-w", edge: "left" },
    runs: { cssVar: "--runs-w", edge: "left" }
  };
  var panelHandles = {};
  var cardMaxed = false, cardRestoreW = null, cardSnap = "half", cardLngLat = null, cardDrag = null, cardSnapMoved = false;
  var ICON_MAX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/></svg>';
  var ICON_RESTORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 10V5m0 5h5M10 14v5m0-5H5M20 4l-6 6M4 20l6-6"/></svg>';

  function defaultCardW() {
    // Unified desktop field-guide panel width (392px default).
    return 392;
  }
  function panelMaxW() { return Math.max(PANEL_MIN_W, Math.floor(Math.min(window.innerWidth, 2160) * 0.5) - 16); }
  function readPanelWidths() {
    try {
      var o = JSON.parse(localStorage.getItem(PANEL_W_KEY) || "{}");
      return o && typeof o === "object" ? o : {};
    } catch (e) { return {}; }
  }
  function activeCardW() {
    var saved = readPanelWidths().card;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return defaultCardW();
  }
  function activeLayersW() {
    var saved = readPanelWidths().layers;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return 392;
  }
  function savePanelWidth(key, px) {
    try {
      var o = readPanelWidths();
      if (px == null) delete o[key];
      else o[key] = Math.round(px);
      localStorage.setItem(PANEL_W_KEY, JSON.stringify(o));
    } catch (e) { /* private mode */ }
  }
  function syncCardMaxBtn(explicitW) {
    if (!card) return;
    var w = explicitW != null ? explicitW : Math.round(card.getBoundingClientRect().width || activeCardW());
    cardMaxed = !phone() && w >= panelMaxW() - 4;
    card.classList.toggle("card-maxed", cardMaxed);
    var mb = card.querySelector(".card-max");
    if (mb) {
      mb.setAttribute("aria-pressed", String(cardMaxed));
      mb.setAttribute("aria-label", cardMaxed ? "Restore card width" : "Expand card width");
      mb.setAttribute("title", cardMaxed ? "Restore width" : "Expand width");
      mb.innerHTML = cardMaxed ? ICON_RESTORE : ICON_MAX;
    }
  }
  function applyPanelWidth(key, px) {
    var spec = PANEL_SPEC[key];
    if (!spec) return null;
    if (px == null || !isFinite(px)) {
      document.documentElement.style.removeProperty(spec.cssVar);
      updatePanelAria(key);
      if (key === "card") syncCardMaxBtn(defaultCardW());
      return null;
    }
    var clamped = Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), px)));
    document.documentElement.style.setProperty(spec.cssVar, clamped + "px");
    updatePanelAria(key, clamped);
    if (key === "card") syncCardMaxBtn(clamped);
    return clamped;
  }
  function updatePanelAria(key, explicitW) {
    var rec = panelHandles[key];
    if (!rec || !rec.grip) return;
    var max = panelMaxW();
    var w = explicitW != null ? explicitW : Math.round(rec.el.getBoundingClientRect().width || PANEL_MIN_W);
    rec.grip.setAttribute("aria-valuemin", String(PANEL_MIN_W));
    rec.grip.setAttribute("aria-valuemax", String(max));
    rec.grip.setAttribute("aria-valuenow", String(Math.max(PANEL_MIN_W, Math.min(max, w))));
  }
  function animMs(ms) {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
  }
  function notifyPanelResize(key, w, reframe) {
    try { window.dispatchEvent(new CustomEvent("salish:panel-resize", { detail: { panel: key, width: w } })); } catch (e) { /* old browser */ }
    if (key === "card") {
      try { window.dispatchEvent(new CustomEvent("salish:card-resize", { detail: { width: w || activeCardW(), snap: cardSnap, phone: phone() } })); } catch (e) { /* old browser */ }
      if (reframe && cardLngLat && !card.hidden) {
        if (tappedHole) revealTappedHole();
        else if (!card.querySelector(".hs-live")) map.easeTo({ center: cardLngLat, padding: cardMapPadding(), duration: animMs(350) });
      }
    }
    if (key === "card" || key === "sheet") redrawTideCharts();
  }
  function syncGripPosition(el, grip) {
    if (!el || !grip || !grip.isConnected) return;
    if (el.id === "runs" || el.id === "card") { grip.style.top = "0px"; grip.style.height = "100%"; return; }
    var h = el.clientHeight || el.offsetHeight;
    grip.style.top = el.scrollTop + "px";
    grip.style.height = h > 0 ? h + "px" : "100%";
  }
  function attachPanelResize(el, key) {
    var spec = PANEL_SPEC[key];
    if (!el || !spec) return null;
    var saved = readPanelWidths()[key];
    if (typeof saved === "number" && isFinite(saved)) applyPanelWidth(key, saved);
    var existing = el.querySelector(":scope > .st-resize-grip");
    if (existing) {
      panelHandles[key] = { el: el, grip: existing };
      syncGripPosition(el, existing);
      updatePanelAria(key);
      return existing;
    }
    var g = document.createElement("div");
    g.className = "st-resize-grip " + spec.edge;
    g.setAttribute("role", "separator");
    g.setAttribute("aria-orientation", "vertical");
    g.setAttribute("aria-label", "Resize panel");
    g.setAttribute("tabindex", "0");
    g.setAttribute("data-resize-panel", key);
    g.title = "Drag to resize · Double-click to reset";
    el.insertBefore(g, el.firstChild);
    panelHandles[key] = { el: el, grip: g };
    syncGripPosition(el, g);
    updatePanelAria(key);

    if (!el._stScrollSync) {
      el._stScrollSync = true;
      el.addEventListener("scroll", function () {
        var rec = panelHandles[key];
        if (rec && rec.grip) syncGripPosition(el, rec.grip);
      }, { passive: true });
      if (window.ResizeObserver) {
        new ResizeObserver(function () {
          var rec = panelHandles[key];
          if (rec && rec.grip) { syncGripPosition(el, rec.grip); updatePanelAria(key); }
        }).observe(el);
      }
    }

    var drag = null;
    g.addEventListener("pointerdown", function (e) {
      if (phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      e.stopPropagation();
      var startW = Math.round(el.getBoundingClientRect().width);
      drag = { id: e.pointerId, startX: e.clientX, startW: startW, lastW: startW };
      g.classList.add("dragging");
      document.body.classList.add("st-resizing");
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    g.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.startX;
      var next = spec.edge === "left" ? drag.startW - dx : drag.startW + dx;
      drag.lastW = applyPanelWidth(key, next);
      syncGripPosition(el, g);
      notifyPanelResize(key, drag.lastW, false);
    });
    var endResize = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var finalW = drag.lastW;
      drag = null;
      g.classList.remove("dragging");
      document.body.classList.remove("st-resizing");
      try { g.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (finalW != null) savePanelWidth(key, finalW);
      notifyPanelResize(key, finalW, true);
    };
    g.addEventListener("pointerup", endResize);
    g.addEventListener("pointercancel", endResize);

    g.addEventListener("dblclick", function (e) {
      if (phone()) return;
      e.preventDefault();
      e.stopPropagation();
      savePanelWidth(key, null);
      applyPanelWidth(key, null);
      requestAnimationFrame(function () {
        syncGripPosition(el, g);
        updatePanelAria(key);
        notifyPanelResize(key, null, true);
      });
    });

    g.addEventListener("keydown", function (e) {
      if (phone()) return;
      var step = e.shiftKey ? 48 : 24;
      var cur = Math.round(el.getBoundingClientRect().width || PANEL_MIN_W);
      var next = null;
      if (e.key === "ArrowLeft") next = spec.edge === "left" ? cur + step : cur - step;
      else if (e.key === "ArrowRight") next = spec.edge === "left" ? cur - step : cur + step;
      else if (e.key === "Home") next = PANEL_MIN_W;
      else if (e.key === "End") next = panelMaxW();
      else if (e.key === "Enter" || e.key === "0") {
        e.preventDefault();
        savePanelWidth(key, null);
        applyPanelWidth(key, null);
        requestAnimationFrame(function () { syncGripPosition(el, g); updatePanelAria(key); notifyPanelResize(key, null, true); });
        return;
      } else return;
      e.preventDefault();
      var applied = applyPanelWidth(key, next);
      if (applied != null) savePanelWidth(key, applied);
      syncGripPosition(el, g);
      notifyPanelResize(key, applied, true);
    });
    return g;
  }
  function clampSavedPanelsOnResize() {
    if (phone()) return;
    var saved = readPanelWidths();
    Object.keys(PANEL_SPEC).forEach(function (key) {
      if (typeof saved[key] === "number" && isFinite(saved[key])) applyPanelWidth(key, saved[key]);
      var rec = panelHandles[key];
      if (rec && rec.grip) { syncGripPosition(rec.el, rec.grip); updatePanelAria(key); }
    });
  }
  window.addEventListener("resize", clampSavedPanelsOnResize);
  // ---- responsive .rc-cal observer: every run calendar (#runs, #card .wc, #waters) decides narrow/stacked by its own width ----
  var CAL_NARROW_W = 500;
  var calSeen = typeof WeakSet === "function" ? new WeakSet() : null;
  function syncOneCal(cal) {
    if (!cal || !cal.isConnected) return;
    var w = cal.clientWidth;
    if (w > 0) cal.classList.toggle("rc-narrow", w < CAL_NARROW_W);
  }
  var calRO = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (entry) { syncOneCal(entry.target); });
  }) : null;
  function watchCalendars(root) {
    var base = root && root.querySelectorAll ? root : document;
    var list = Array.prototype.slice.call(base.querySelectorAll(".rc-cal"));
    if (root && root.classList && root.classList.contains("rc-cal")) list.unshift(root);
    list.forEach(function (cal) {
      if (calRO && (!calSeen || !calSeen.has(cal))) {
        if (calSeen) calSeen.add(cal);
        calRO.observe(cal);
      }
      syncOneCal(cal);
    });
  }
  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        for (var i = 0; i < m.addedNodes.length; i++) {
          var n = m.addedNodes[i];
          if (n && n.nodeType === 1) watchCalendars(n);
        }
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener("resize", function () { watchCalendars(document); });
  watchCalendars(document);

  window.SalishPanels = {
    attach: attachPanelResize,
    reset: function (key) { savePanelWidth(key, null); applyPanelWidth(key, null); },
    widths: readPanelWidths,
    maxW: panelMaxW,
    syncCalendars: function () { watchCalendars(document); }
  };
  if (sheet) attachPanelResize(sheet, "sheet");
  var layersPanel = document.getElementById("layers");
  if (layersPanel) attachPanelResize(layersPanel, "layers");
  if (card) attachPanelResize(card, "card");

  // ---- phone snap sheet (peek/half/full) + desktop expand/restore chrome for #card ----
  function snapMetrics() {
    var H = window.innerHeight;
    var land = phone() && H <= 500;
    var topLim = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--below-wx")) || (land ? 56 : 112);
    var dockH = (phone() && dock && dock.offsetHeight) ? dock.offsetHeight : (phone() ? (land ? 48 : 52) : 0);
    var avail = Math.max(160, Math.round(H - topLim - dockH));
    var full = avail;
    // Phone sheet spec: peek 112px (keeping map >=60% at rest), half 56vh, full.
    var maxPeekFor60 = Math.max(64, Math.floor(H * 0.40 - topLim));
    var peek = land ? Math.min(88, Math.max(64, Math.round(avail * 0.34))) : Math.min(112, Math.max(88, maxPeekFor60));
    var half = Math.min(full, Math.max(peek + 48, Math.min(full - 44, Math.round(H * 0.56))));
    return { peek: peek, half: half, full: full };
  }
  function snapHeight(name) {
    var m = snapMetrics();
    return m[name] || m.half;
  }
  function applyPhoneSnap(snap) {
    var m = snapMetrics();
    cardSnap = (snap === "peek" || snap === "half" || snap === "full") ? snap : "half";
    var y = Math.max(0, m.full - m[cardSnap]);
    card.dataset.snap = cardSnap;
    document.body.setAttribute("data-card-snap", cardSnap);
    document.documentElement.style.setProperty("--card-full", m.full + "px");
    document.documentElement.style.setProperty("--card-y", y + "px");
    document.documentElement.style.setProperty("--card-vis", m[cardSnap] + "px");
    if (phone()) document.documentElement.style.setProperty("--peek", (m[cardSnap] + dockPx() + 6) + "px");
    card.style.transform = "";
    var sb = card.querySelector(".card-snap-btn");
    if (sb) {
      var nextLabel = cardSnap === "half" ? "Expand to full height" : cardSnap === "full" ? "Collapse to peek" : "Expand to half height";
      sb.setAttribute("aria-label", "Card size: " + cardSnap + ". " + nextLabel);
    }
    var st = card.querySelector(".card-snap-tag");
    if (st) st.textContent = cardSnap === "full" ? "Full" : cardSnap === "peek" ? "Peek" : "Half";
  }
  function cardMapPadding(forceCardOpen) {
    var W = window.innerWidth, H = window.innerHeight;
    var cardVis = !!(forceCardOpen || !card.hidden);
    if (phone()) {
      var vis = cardVis ? snapHeight(cardSnap) : peekPx();
      var topPad = H <= 500 ? 56 : 108;
      var bot = Math.max(48, Math.min(vis + 18, Math.max(48, H - topPad - 80)));
      // A short map may put the selected pin underneath the two control rows.
      // Use the settled lift, not a bounding box mid-transition. The pin sits
      // at (H + topPad - bot) / 2. Keep at least 22px above the controls.
      if (cardVis && cardSnap === "half") {
        var controls = document.querySelector(".maplibregl-ctrl-bottom-right");
        if (controls && H <= 500) {
          // In landscape the one-row controls and the scale flank the pin.
          // Reserve the compass slot even before the first map rotation.
          var scale = document.querySelector(".maplibregl-ctrl-bottom-left");
          var compass = controls.querySelector(".maplibregl-ctrl-compass");
          var l = (scale ? scale.offsetWidth : 24) + 8;
          var r = W - controls.offsetLeft + (compass && !compass.offsetWidth ? 44 : 0) + 8;
          if (W - l - r >= 48) return { top: topPad, bottom: bot, left: l, right: r };
        } else if (controls && controls.offsetHeight && controls.offsetLeft < W / 2 + 60) {
          var gap = parseFloat(getComputedStyle(controls).marginBottom) || 0;
          var controlsTop = H - vis - dockPx() - 6 - controls.offsetHeight - gap;
          var pinLimit = Math.max(topPad + 8, controlsTop - 22);
          bot = Math.max(bot, H + topPad - 2 * pinLimit);
        }
      }
      return { top: topPad, bottom: bot, left: 24, right: 24 };
    }
    var sheetOpen = !!(sheet && sheet.classList.contains("desk-open"));
    var leftW = sheetOpen && sheet.offsetWidth ? (sheet.offsetLeft + sheet.offsetWidth + 24) : 40;
    var rightW = cardVis ? ((card.offsetWidth || activeCardW()) + 28) : (panel && !panel.hidden ? ((panel.offsetWidth || activeLayersW()) + 28) : 40);
    if (W - leftW - rightW < 220) {
      leftW = 40;
      rightW = Math.min(rightW, Math.max(40, W - 260));
    }
    return { top: 108, bottom: 48, left: leftW, right: rightW };
  }
  function notifyCardResize(reframe) {
    notifyPanelResize("card", activeCardW(), reframe);
  }
  // A pin selected on the chart is already in view. Pan only the pixels
  // required to clear the new sheet or side panel, preserving chart scale.
  function revealTappedHole() {
    var pad = cardMapPadding(), p = map.project(cardLngLat);
    var right = window.innerWidth - pad.right, bottom = window.innerHeight - pad.bottom;
    if (phone()) bottom = Math.min(bottom, window.innerHeight - snapHeight(cardSnap) - dockPx() - 22);
    if (right <= pad.left || bottom <= pad.top) return;
    var dx = p.x - Math.max(pad.left, Math.min(right, p.x));
    var dy = p.y - Math.max(pad.top, Math.min(bottom, p.y));
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) map.panBy([dx,dy], { duration: animMs(180) });
  }
  function mountCardChrome(html) {
    card.innerHTML =
      '<div class="card-dragbar">' +
        '<button type="button" class="card-snap-btn" aria-label="Resize card height"><span class="card-grip-pill" aria-hidden="true"></span><span class="card-snap-tag" aria-hidden="true">Half</span></button>' +
      '</div>' +
      '<div class="card-ctrls">' +
        '<button type="button" class="card-max" aria-label="Expand card width" aria-pressed="false" title="Expand width">' + ICON_MAX + '</button>' +
        '<button type="button" class="x" aria-label="Close card" title="Close">×</button>' +
      '</div>' +
      '<div class="card-scroll">' + html + '</div>';
    // Remove duplicate inner .x from injected card HTML (our unified 44px .card-ctrls .x handles close)
    var innerX = card.querySelectorAll(".card-scroll .x");
    innerX.forEach(function (el) { el.remove(); });
    card.querySelector(".card-ctrls .x").addEventListener("click", closeCard);
    var maxBtn = card.querySelector(".card-max");
    maxBtn.addEventListener("click", function () {
      if (phone()) return;
      if (cardMaxed) {
        var restore = cardRestoreW;
        cardRestoreW = null;
        if (restore != null) { applyPanelWidth("card", restore); savePanelWidth("card", restore); }
        else { savePanelWidth("card", null); applyPanelWidth("card", null); }
      } else {
        var saved = readPanelWidths().card;
        cardRestoreW = (typeof saved === "number" && isFinite(saved)) ? saved : null;
        var mx = applyPanelWidth("card", panelMaxW());
        if (mx != null) savePanelWidth("card", mx);
      }
      notifyPanelResize("card", activeCardW(), true);
    });
    // Phone bottom-sheet drag handle (peek / half / full)
    var dragbar = card.querySelector(".card-dragbar"), snapBtn = card.querySelector(".card-snap-btn");
    snapBtn.addEventListener("click", function () {
      if (cardSnapMoved) { cardSnapMoved = false; return; }
      var next = cardSnap === "half" ? "full" : cardSnap === "full" ? "peek" : "half";
      applyPhoneSnap(next);
      notifyCardResize(true);
    });
    snapBtn.addEventListener("keydown", function (e) {
      if (!phone()) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        applyPhoneSnap(cardSnap === "peek" ? "half" : "full");
        notifyCardResize(true);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        applyPhoneSnap(cardSnap === "full" ? "half" : "peek");
        notifyCardResize(true);
      }
    });
    dragbar.addEventListener("pointerdown", function (e) {
      if (!phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      var m = snapMetrics();
      cardDrag = { id: e.pointerId, startY: e.clientY, startVis: m[cardSnap], full: m.full, on: false, dy: 0 };
    });

    attachPanelResize(card, "card");
    watchCalendars(card);
    if (phone()) applyPhoneSnap(cardSnap);
    else syncCardMaxBtn(activeCardW());
  }
  window.addEventListener("pointermove", function (e) {
    if (!cardDrag || e.pointerId !== cardDrag.id) return;
    var dy = e.clientY - cardDrag.startY;
    if (!cardDrag.on) {
      if (Math.abs(dy) < 6) return;
      cardDrag.on = true;
      card.classList.add("dragging");
    }
    cardDrag.dy = dy;
    var y = Math.max(0, (cardDrag.full - cardDrag.startVis) + dy);
    card.style.transform = "translateY(" + y + "px)";
  });
  var endCardDragGlobal = function (e) {
    if (!cardDrag || e.pointerId !== cardDrag.id) return;
    var d = cardDrag;
    cardDrag = null;
    if (!d.on) return;
    card.classList.remove("dragging");
    cardSnapMoved = true;
    setTimeout(function () { cardSnapMoved = false; }, 0);
    var m = snapMetrics();
    var endVis = d.startVis - d.dy;
    if (endVis < m.peek - 75) { closeCard(); return; }
    var target = "half";
    if (d.dy < -48) target = d.startVis < m.half - 10 ? "half" : "full";
    else if (d.dy > 48) target = d.startVis > m.half + 10 ? "half" : "peek";
    else {
      var opts = [["peek", m.peek], ["half", m.half], ["full", m.full]];
      opts.sort(function (a, b) { return Math.abs(a[1] - endVis) - Math.abs(b[1] - endVis); });
      target = opts[0][0];
    }
    applyPhoneSnap(target);
    notifyCardResize(true);
  };
  window.addEventListener("pointerup", endCardDragGlobal);
  window.addEventListener("pointercancel", endCardDragGlobal);
  var chartRedrawTimer = null;
  function redrawTideCharts() {
    clearTimeout(chartRedrawTimer);
    chartRedrawTimer = setTimeout(function () {
      if (!predData) return;
      if (openCurrent && !card.hidden) {
        var st = predData.currents && predData.currents[openCurrent];
        var cbox = card.querySelector("[data-current-chart]");
        if (cbox && st) cbox.innerHTML = currentHeroChart(st, NOW(), chartWidthFor("card"));
        var box = card.querySelector("[data-tide-chart]");
        var tn = st && nearestTide(st.lat, st.lon);
        if (box && tn) box.innerHTML = tideHeroChart(tn, NOW(), tn.name + " tide", chartWidthFor("card"), pairedCurrent(tn, st));
      }
      if (sheet && (!phone() ? sheet.classList.contains("desk-open") : sheet.classList.contains("open"))) {
        showTide(predData);
      }
    }, 60);
  }
  window.addEventListener("salish:card-resize", redrawTideCharts);
  window.addEventListener("resize", function () {
    if (!card.hidden) {
      if (phone()) applyPhoneSnap(cardSnap);
      else syncCardMaxBtn(activeCardW());
    }
    if (!phone() && deskHotOpen && ((!card.hidden) || (panel && !panel.hidden)) && bothPanelsUnder60()) {
      setDeskHot(false);
    }
    redrawTideCharts();
  });

  // Remember only a public catalogue key in this visit. Rebuild the card
  // from current records, never from cached HTML, directions or a private pin.
  var VALID_CARD_KINDS = { place: 1, hole: 1, water: 1, station: 1, wind: 1 };
  function cleanCardRef(ref) {
    if (!ref || ref.private === true || ref.public === false || typeof ref.kind !== "string" || typeof ref.id !== "string") return null;
    var kind = ref.kind, id = ref.id;
    if (!Object.prototype.hasOwnProperty.call(VALID_CARD_KINDS, kind)) return null;
    if (!id || id.length > 120 || id !== id.trim()) return null;
    if (/(?:waypoint|(?:^|[^a-z])(?:wp|private|pin|gps|lat|lon|lng)(?:[^a-z]|$)|[+-]?\d+\.\d+\s*[,/ ]\s*[+-]?\d+\.\d+)/i.test(id)) return null;
    if (kind === "place") {
      if (!/^(?:launch|pier|beach):[\p{L}\p{M}0-9:_./ ()\[\]'\u2019,&#-]+$/u.test(id)) return null;
    } else if (!/^[A-Za-z0-9][A-Za-z0-9:_./ -]*$/.test(id)) return null;
    return { kind: kind, id: id };
  }
  function writeCardState(ref) {
    pendingCard = null;
    if (arrival) arrival.hidden = true;
    activeCardRef = cleanCardRef(ref);
    try {
      if (activeCardRef) {
        history.replaceState(Object.assign({}, history.state, { stMapCard: activeCardRef }), "");
      } else if (history.state && history.state.stMapCard) {
        var state = Object.assign({}, history.state);
        delete state.stMapCard;
        history.replaceState(state, "");
      }
    } catch (e) { /* browsing with history disabled */ }
    return activeCardRef;
  }
  var publicLookup;
  var pendingCard = null;
  try { if (camera) pendingCard = cleanCardRef(history.state.stMapCard); } catch (e) {}
  if (!pendingCard && opening && opening.request) {
    pendingCard = opening.request.kind ? cleanCardRef(opening.request) : opening.request;
  }
  var arrival = document.getElementById("placeArrival");
  function cancelReturn() {
    if (arrival && pendingCard && opening && opening.source === "spot") {
      arrival.textContent = "Selection cancelled. Use Search to return to the place.";
      setTimeout(function () { arrival.hidden = true; }, 3200);
    }
    pendingCard = null;
  }
  if (arrival && pendingCard && opening && opening.source === "spot") {
    arrival.hidden = false;
    setTimeout(function () {
      if (!arrival.hidden && pendingCard) arrival.textContent = "Still locating this place. Try Search if the connection is slow.";
    }, 7000);
  }
  if (pendingCard) {
    ["pointerdown", "wheel", "keydown", "pagehide", "hashchange", "popstate"].forEach(function (event) {
      window.addEventListener(event, cancelReturn, { capture: true, passive: true, once: true });
    });
  }
  // The map and its add-ons may finish loading in either order. A delayed
  // lookup must yield to input, Close, a newer selection or another visit.
  function restorePublicCard(kind, resolve) {
    var ref = pendingCard;
    if (!ref || (ref.kind && ref.kind !== kind)) return;
    function wanted() {
      if (pendingCard !== ref || !card.hidden || (opening && !intent.current(opening))) return false;
      return !!returnCamera() || !!(opening && opening.source === "spot");
    }
    function start() {
      if (!wanted()) return;
      if (ref.kind) { resolve(ref.id, wanted); return; }
      // Untyped deep links must identify a single public record. Fail closed if
      // an inventory could not load. Normal map loads never pay for this scan.
      if (!publicLookup) publicLookup = Promise.all(["waters.json","hotspots.json","predictions.json"].map(function (file) {
        return getJSON("./data/" + file);
      })).then(function (items) {
        var refs = items[0].waters.map(function (w) { return {kind:"water",id:w.id}; })
          .concat(items[1].spots.map(function (h) { return {kind:"hole",id:h.spot_id}; }))
          .concat(Object.keys(items[2].currents).map(function (id) { return {kind:"station",id:id}; }));
        return wanted() && intent.resolve(opening, refs);
      }).catch(function () { return null; });
      publicLookup.then(function (found) { if (found && found.kind === kind && wanted()) resolve(found.id, wanted); });
    }
    if (window.SalishEngineReady) start();
    else window.addEventListener("salish:engine", start, { once: true });
  }
  window.SalishCardState = { restore: restorePublicCard };
  // The calendar day describes the trip, while 'at' is the independently
  // chosen prediction instant. Wait for the toolbar to read its entry first.
  function restoreTripTime(event) {
    var scrub = window.SalishTimeScrubber, clock = window.SalishTime;
    if (!scrub || !scrub.restore || !clock) return;
    var target, saved = camera && camera.readingTime;
    if (event && event.persisted) {
      if (clock.live() || clock.now() > Date.now()) return;
      target = clock.now();
    } else if (saved && Number.isFinite(saved.baseMs) && Number.isFinite(saved.offsetHours) &&
               saved.offsetHours > 0 && saved.offsetHours <= 36 && [0.5,1].includes(saved.step)) {
      target = saved.baseMs + saved.offsetHours * 3600000;
    } else {
      if (camera && camera.returnedLive) return;
      var q = new URLSearchParams(location.search);
      if (onceParam(q, "at") == null) return;
      target = window.SalishPlan && window.SalishPlan.get().at;
    }
    if (!clock.live() && clock.now() === target && target > Date.now() && target <= Date.now() + 36 * 3600000) return;
    scrub.restore(target);
  }
  document.addEventListener("DOMContentLoaded", restoreTripTime, {once:true});
  window.addEventListener("pageshow", function (e) { if (e.persisted) restoreTripTime(e); });
  // Without Navigation API, only a plain same-tab Book click with a public
  // card can carry a return entry. Keep the camera in history, never the URL.
  window.addEventListener("click", function (e) {
    var nav = window.navigation;
    if (!activeCardRef || (nav && nav.currentEntry && nav.entries && nav.traverseTo) ||
        e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var link = e.target.closest && e.target.closest("a[href]");
    if (!link || link.target || link.hasAttribute("download") || location.hash) return;
    var planner = window.SalishPlan;
    if (!planner || !planner.readingDestination || !planner.readingDestination(link.href)) return;
    try {
      var view = returnCamera();
      if (!view || !history.pushState) return;
      var entry = { stMapCamera: view, stMapCard: activeCardRef, stModes: history.state.stModes };
      history.pushState({ stBookMap: entry }, "", link.href);
      e.preventDefault();
      location.reload();
    } catch (err) { /* Keep the native link if the browser refused the entry. */ }
  });
  var cardTrigger = null, cardAnimToken = 0, cardCloseTimer = null, cardOpenRaf1 = null, cardOpenRaf2 = null, popstateRestoring = false, activePlaceCtx = null, cardLifecycleState = "closed";
  function setCardLifecycle(state, seq) {
    cardLifecycleState = state;
    if (card && typeof card.setAttribute === "function") {
      card.setAttribute("data-card-state", state);
      if (seq != null) card.setAttribute("data-card-open-seq", String(seq));
    }
  }
  function clearCardAsync() {
    if (cardCloseTimer != null) { clearTimeout(cardCloseTimer); cardCloseTimer = null; }
    if (cardOpenRaf1 != null) { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(cardOpenRaf1); cardOpenRaf1 = null; }
    if (cardOpenRaf2 != null) { if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(cardOpenRaf2); cardOpenRaf2 = null; }
  }
  function isCardOpenOrOpening() {
    if (!card || card.hidden || cardLifecycleState === "closing") return false;
    return !!(cardLifecycleState === "opening" || cardLifecycleState === "open" ||
      card.classList.contains("open") || (card.dataset && card.dataset.opening === "1") ||
      cardOpenRaf1 != null || cardOpenRaf2 != null);
  }
  if (typeof window !== "undefined") {
    window.SalishCardLifecycle = {
      isOpenOrOpening: isCardOpenOrOpening,
      state: function () { return cardLifecycleState; },
      openSeq: function () { return cardAnimToken; },
      snapshot: function () { return { state: cardLifecycleState, openSeq: cardAnimToken, open: isCardOpenOrOpening() }; }
    };
  }
  function openCard(html, lngLat, opts) {
    if (typeof exitStatewideOverview === "function" && statewideOverview) {
      exitStatewideOverview("card", lngLat ? { lat: Array.isArray(lngLat) ? lngLat[1] : lngLat.lat, lon: Array.isArray(lngLat) ? lngLat[0] : lngLat.lng } : null);
    }
    var animToken = ++cardAnimToken;
    clearCardAsync();
    if (pendingCard && opening && opening.source === "spot" && !returnCamera() && opts && opts.ref &&
        opts.ref.id === pendingCard.id) opts = Object.assign({},opts,{preserveCamera:false});
    var prevLakeTrip = null;
    try { prevLakeTrip = history.state && typeof history.state.stLakeTrip === "string" ? history.state.stLakeTrip : null; } catch (e) {}
    writeCardState(opts && opts.ref);
    var isPop = !!(opts && opts.fromPop) || popstateRestoring;
    var nextLakeTrip = (opts && typeof opts.lakeTripId === "string" && opts.lakeTripId) ? opts.lakeTripId : null;
    try {
      var hCur = history.state && typeof history.state === "object" ? Object.assign({}, history.state) : {};
      if (nextLakeTrip) hCur.stLakeTrip = nextLakeTrip;
      else delete hCur.stLakeTrip;
      var nextHash0 = safeLocationHash();
      if (nextHash0 !== (location.hash || "")) {
        history.replaceState(hCur, "", location.pathname + (location.search || "") + nextHash0);
      } else {
        history.replaceState(hCur, "");
      }
    } catch (e) {}
    if (opts && opts.placeCtx) {
      activePlaceCtx = opts.placeCtx;
      if (!isPop) {
        if (window.SalishModes && typeof window.SalishModes.syncPlace === "function") {
          window.SalishModes.syncPlace(opts.placeCtx);
        } else {
          window.__stPendingPlaceCtx = opts.placeCtx;
        }
      } else if (window.SalishIntent && typeof window.SalishIntent.syncPlace === "function") {
        window.SalishIntent.syncPlace(opts.placeCtx);
      }
    } else if (nextLakeTrip) {
      activePlaceCtx = (opts && opts.lakePlaceCtx) || { kind: "area", id: nextLakeTrip, area: nextLakeTrip, water: "fresh", access: ["boat", "shore"], reference: true, forceWater: true };
    } else {
      activePlaceCtx = null;
      delete window.__stPendingPlaceCtx;
      if (!isPop) {
        if (window.SalishIntent && typeof window.SalishIntent.clearPlace === "function") {
          window.SalishIntent.clearPlace(prevLakeTrip ? { area: prevLakeTrip } : undefined);
        }
        try {
          var curS = location.search || "";
          var nextS = window.SalishMapIntent && typeof window.SalishMapIntent.clearPlaceFromSearch === "function"
            ? window.SalishMapIntent.clearPlaceFromSearch(curS, prevLakeTrip) : curS;
          var hSan = history.state && typeof history.state === "object" ? Object.assign({}, history.state) : {};
          delete hSan.stLakeTrip;
          if (!activeCardRef) delete hSan.stMapCard;
          var nextHash = safeLocationHash();
          if (nextS !== curS || nextHash !== (location.hash || "")) {
            var nextPath = location.pathname + nextS;
            if (hSan.stMapCamera) hSan.stMapCamera = Object.assign({}, hSan.stMapCamera, { path: nextPath });
            history.replaceState(hSan, "", nextPath + nextHash);
          }
        } catch (e) {}
      }
    }
    var restoredPadding = opts && opts.preserveCamera && camera && camera.tapPadding;
    tappedHole = !!(activeCardRef && activeCardRef.kind === "hole" && (opts.fromMapTap || restoredPadding));
    var ae = document.activeElement;
    if (card.hidden && ae && ae !== document.body && !card.contains(ae) &&
        !(ae.closest && (ae.closest(".ds") || ae.closest("[inert]")))) {
      cardTrigger = ae;
    }
    openCurrent = null;
    openWind = null;
    // DESIGN.md §25.2: Recon card on the right replaces Layers; closing it brings Layers back on desktop.
    if (panel && !panel.hidden) {
      if (!phone()) layersReturnAfterCard = true;
      setLayersOpen(false, false);
    }
    // Desktop 60% map rule: if opening right card with left drawer open leaves < 60% map, collapse left drawer.
    if (!phone() && deskHotOpen && bothPanelsUnder60(activeCardW())) {
      setDeskHot(false);
    }
    syncBelowWx();
    if (phone()) setSheet(false); // one bottom sheet at a time on phone
    cardLngLat = lngLat ? maplibregl.LngLat.convert(lngLat) : null;
    placeArea = null;
    if (cardLngLat && activeCardRef && activeCardRef.kind === "place") {
      var selected = activeCardRef, pin = cardLngLat;
      getJSON("./data/places.geojson").then(function (catalog) {
        if (activeCardRef !== selected) return;
        var hit = catalog.features.find(function (f) {
          var p = f.properties, xy = f.geometry.coordinates;
          return p.kind + ":" + p.name === selected.id && Math.abs(pin.lng-xy[0]) < 1e-5 && Math.abs(pin.lat-xy[1]) < 1e-5;
        });
        placeArea = hit && hit.properties.marine_area;
        paintHome();
      }).catch(function () {});
    }
    if (cardLngLat && activeCardRef) paintHome();
    cardSnap = "half";
    if (card && card.dataset) card.dataset.opening = "1";
    mountCardChrome(html);
    card.hidden = false;
    setCardLifecycle(card.classList && typeof card.classList.contains === "function" && card.classList.contains("open") ? "open" : "opening", animToken);
    document.body.classList.add("card-open");
    sheet.classList.add("dim");
    var finishOpenCard = function () {
      if (animToken !== cardAnimToken) return;
      card.classList.add("open");
      setCardLifecycle("open", animToken);
      if (card && card.dataset) delete card.dataset.opening;
    };
    var reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (opts && opts.immediateDesktopReveal && !phone()) {
      // Explicit opt-in for desktop hole opening: flush real initial off-screen transform style so the 140ms normal-motion
      // CSS slide starts on the next paint frame, while reduced-motion reveals on the first paint frame.
      try { void card.offsetWidth; } catch (e) {}
      if (!reducedMotion && card && card.classList) card.classList.add("st-quick-in");
      finishOpenCard();
    } else {
      if (card && card.classList) card.classList.remove("st-quick-in");
      cardOpenRaf1 = requestAnimationFrame(function () {
        cardOpenRaf1 = null;
        if (animToken !== cardAnimToken) return;
        if (reducedMotion) {
          finishOpenCard();
        } else {
          cardOpenRaf2 = requestAnimationFrame(function () {
            cardOpenRaf2 = null;
            finishOpenCard();
          });
        }
      });
    }
    var sc = card.querySelector(".card-scroll");
    if (sc) sc.scrollTop = 0;
    var postPaintRef = activeCardRef, postPaintOpts = opts;
    var runPostPaintCardWork = function () {
      if (animToken !== cardAnimToken || card.hidden) return;
      if (window.SalishSpecies) window.SalishSpecies.render(card); // species.js: "How to fish here" tabs
      // Cross-worker hole highlight & SalishDepth.setTargetBand hook.
      if (typeof setSelectedHole === "function") {
        if (postPaintRef && postPaintRef.kind === "hole") {
          var bandEl = card.querySelector("[data-target-band]");
          var band = (postPaintOpts && parseTargetBand(postPaintOpts.targetBand)) || (bandEl && parseTargetBand(bandEl.getAttribute("data-target-band")));
          setSelectedHole(postPaintRef.id, band);
        } else if (typeof selectedHoleId !== "undefined" && selectedHoleId) {
          setSelectedHole(null, null);
        }
      }
    };
    if (typeof requestAnimationFrame === "function" && typeof setTimeout === "function") {
      requestAnimationFrame(function () { setTimeout(runPostPaintCardWork, 0); });
    } else if (typeof setTimeout === "function") {
      setTimeout(runPostPaintCardWork, 0);
    } else {
      runPostPaintCardWork();
    }
    if (cardLngLat) {
      var cardIsMarine;
      if (opts && typeof opts.isMarine === "boolean") {
        cardIsMarine = opts.isMarine;
      } else if (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget &&
          Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon) &&
          (+cardLngLat.lat).toFixed(4) === (+selectedOverviewTarget.lat).toFixed(4) && (+cardLngLat.lng).toFixed(4) === (+selectedOverviewTarget.lon).toFixed(4) &&
          typeof selectedOverviewTarget.is_marine === "boolean") {
        cardIsMarine = selectedOverviewTarget.is_marine;
      } else if (activeCardRef && activeCardRef.kind === "water") {
        cardIsMarine = false;
      } else if (activeCardRef && (activeCardRef.kind === "station" || activeCardRef.kind === "hole")) {
        cardIsMarine = true;
      } else if (placeArea) {
        cardIsMarine = true;
      }
      var cardDetail = { lat: cardLngLat.lat, lon: cardLngLat.lng, el: card, openSeq: typeof animToken !== "undefined" ? animToken : null, ref: typeof activeCardRef !== "undefined" ? activeCardRef : null, placeCtx: typeof activePlaceCtx !== "undefined" ? activePlaceCtx : null };
      if (typeof cardIsMarine === "boolean") cardDetail.isMarine = cardIsMarine;
      try { window.dispatchEvent(new CustomEvent("salish:card", { detail: cardDetail })); } catch (e) { /* old browser */ }
    } // weather.js
    if (window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn()) {
      if (typeof window.SalishReconA.onSpotOpened === "function") window.SalishReconA.onSpotOpened();
      var rIsPriv = !!(opts && opts.isPrivate) || !!(card && typeof card.querySelector === "function" && card.querySelector(".wp-top"));
      if (rIsPriv) {
        window.SalishReconA.notifySpot({ kind: "private", id: "private", name: "", waterType: "private", isPrivate: true, lat: null, lon: null });
      } else {
        var rKind = (activeCardRef && activeCardRef.kind) || (nextLakeTrip ? "water" : "spot");
        var rRb = card && typeof card.querySelector === "function" ? card.querySelector(".rb-card[data-rb-place-id]") : null;
        var rId = (activeCardRef && activeCardRef.id) || nextLakeTrip || (rRb && rRb.getAttribute && rRb.getAttribute("data-rb-place-id")) || "";
        var rBareId = rId ? String(rId).replace(/^water:/, "") : "";
        var rH = card && typeof card.querySelector === "function"
          ? (card.querySelector(".rb-htitle h3") || card.querySelector(".lt-trip h2") || card.querySelector(".coast-plan h2") || card.querySelector(".hd h3") || card.querySelector("h2") || card.querySelector("h3"))
          : null;
        var rName = (opts && typeof opts.name === "string" && opts.name.trim()) || (rH && rH.textContent ? rH.textContent.trim() : "") || rBareId || rId;
        var rIsLt = !!(nextLakeTrip || (card && typeof card.querySelector === "function" && card.querySelector(".lt-trip")));
        var rWt = "salt";
        if (opts && (opts.waterType === "lake" || opts.waterType === "river" || opts.waterType === "salt")) {
          rWt = opts.waterType;
        } else if (rIsLt) {
          rWt = "lake";
        } else if (rKind === "water" || (opts && opts.isMarine === false) ||
            (opts && opts.placeCtx && opts.placeCtx.water === "fresh") ||
            (typeof cardIsMarine === "boolean" && cardIsMarine === false)) {
          var rWRec = (rBareId && window.SalishWaters && typeof window.SalishWaters.byId === "function") ? window.SalishWaters.byId(rBareId) : null;
          if (rWRec && rWRec.type === "river") rWt = "river";
          else if (rWRec && rWRec.type) rWt = "lake";
          else {
            var rSub = card && typeof card.querySelector === "function" ? card.querySelector(".rb-sub, .rb-eyebrow, .sub") : null;
            var rProbe = rName + " " + (rSub && rSub.textContent ? rSub.textContent : "");
            rWt = (/\b(river|creek|fork|slough)\b/i.test(rProbe) && !/\b(lake|reservoir|pond|potholes)\b/i.test(rName)) ? "river" : "lake";
          }
        } else if (rKind === "hole" || rKind === "place" || rKind === "station" || rKind === "wind") {
          rWt = "salt";
        }
        var rFinalId = (rKind === "water" || rWt === "lake" || rWt === "river") ? rBareId : rId;
        window.SalishReconA.notifySpot({
          kind: rKind,
          id: rFinalId || (rName ? rName.toLowerCase().replace(/[^a-z0-9]+/g, "-") : "spot"),
          name: rName,
          waterType: rWt,
          lat: cardLngLat ? cardLngLat.lat : null,
          lon: cardLngLat ? cardLngLat.lng : null,
          isPrivate: false,
          stationId: rKind === "station" ? rId : undefined
        });
      }
    }
    // Restore the usable viewport too. An unpadded center sits under the
    // half-height card on phones. Leave the visitor's pan and zoom intact.
    if (cardLngLat && tappedHole) {
      if (!restoredPadding) revealTappedHole();
      else if (["top","bottom","left","right"].every(function (k) {
        return Number.isFinite(restoredPadding[k]) && restoredPadding[k] >= 0;
      }) && restoredPadding.top + restoredPadding.bottom < window.innerHeight &&
          restoredPadding.left + restoredPadding.right < window.innerWidth) map.setPadding(restoredPadding);
    } else if (cardLngLat && opts && opts.deferCameraToCaller) {
      // Caller owns the single post-paint camera transition (e.g. hotspots.js fitBounds or run z12).
    } else if (cardLngLat && opts && opts.preserveCamera) {
      if (!opts.skipMapPadding && !(typeof overviewEaseInFlight !== "undefined" && overviewEaseInFlight)) {
        map.setPadding(cardMapPadding());
      }
    } else if (cardLngLat) {
      var minTargetZ = (typeof overviewEaseInFlight !== "undefined" && overviewEaseInFlight) ? 11.5 : 10.5;
      map.easeTo({ center: cardLngLat, zoom: Math.max(map.getZoom(), minTargetZ), padding: cardMapPadding(), duration: animMs(650) });
    }
    var closeBtn = card.querySelector(".x");
    if (closeBtn && closeBtn.focus && !card.contains(document.activeElement)) closeBtn.focus({ preventScroll: true });
  }
  function closeCard(closeOpts) {
    var animToken = ++cardAnimToken;
    clearCardAsync();
    setCardLifecycle("closing", animToken);
    if (typeof chopSeq !== "undefined") chopSeq++;
    if (card && card.dataset) delete card.dataset.opening;
    activePlaceCtx = null;
    delete window.__stPendingPlaceCtx;
    var prevLakeTrip = null;
    try { prevLakeTrip = history.state && typeof history.state.stLakeTrip === "string" ? history.state.stLakeTrip : null; } catch (e) {}
    if (!(closeOpts && closeOpts.fromPop)) {
      writeCardState(null);
      if (window.SalishIntent && typeof window.SalishIntent.clearPlace === "function") {
        window.SalishIntent.clearPlace(prevLakeTrip ? { area: prevLakeTrip } : undefined);
      }
      try {
        var hClr = history.state && typeof history.state === "object" ? Object.assign({}, history.state) : {};
        var hadLake = Object.prototype.hasOwnProperty.call(hClr, "stLakeTrip");
        if (hadLake) delete hClr.stLakeTrip;
        delete hClr.stMapCard;
        var curSearch = location.search || "";
        var nextSearch = window.SalishMapIntent && typeof window.SalishMapIntent.clearPlaceFromSearch === "function"
          ? window.SalishMapIntent.clearPlaceFromSearch(curSearch, prevLakeTrip) : curSearch;
        var nextHash = safeLocationHash();
        if (nextSearch !== curSearch || nextHash !== (location.hash || "")) {
          var nextPath = location.pathname + nextSearch;
          if (hClr.stMapCamera) hClr.stMapCamera = Object.assign({}, hClr.stMapCamera, { path: nextPath });
          history.replaceState(hClr, "", nextPath + nextHash);
        } else if (hadLake) {
          history.replaceState(hClr, "");
        }
      } catch (e) {}
    } else {
      pendingCard = null;
      activeCardRef = null;
    }
    try { window.dispatchEvent(new Event("salish:card-close")); } catch (e) { /* old browser */ }
    if (window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn() &&
        typeof window.SalishReconA.onSpotClosed === "function") {
      window.SalishReconA.onSpotClosed();
    }
    tappedHole = false;
    var ret = cardTrigger;
    cardTrigger = null;
    openCurrent = null;
    openWind = null;
    cardLngLat = null;
    placeArea = null;
    if (typeof setSelectedHole === "function" && typeof selectedHoleId !== "undefined" && selectedHoleId) setSelectedHole(null, null);
    paintHome();
    if (card && card.classList) card.classList.remove("st-quick-in");
    card.classList.remove("open");
    document.body.classList.remove("card-open", "card-resizing");
    document.body.removeAttribute("data-card-snap");
    sheet.classList.remove("dim");
    cardCloseTimer = setTimeout(function () {
      cardCloseTimer = null;
      if (animToken !== cardAnimToken) return;
      if (!card.classList.contains("open")) { card.hidden = true; setCardLifecycle("closed", animToken); syncPhonePeek(); }
    }, 260);
    var keepFocus = !!(closeOpts && closeOpts.preserveFocus && (!document.activeElement || !card.contains(document.activeElement)));
    if (!phone() && layersReturnAfterCard) {
      layersReturnAfterCard = false;
      setLayersOpen(true, false);
    } else if (!keepFocus) {
      var canFocusRet = !!(ret && ret.isConnected && ret.focus &&
        !(ret.closest && (ret.closest(".ds") || ret.closest("[inert]"))));
      if (canFocusRet) ret.focus({ preventScroll: true });
      if (!canFocusRet || (typeof document !== "undefined" && document.activeElement !== ret)) {
        var fallbackFocus = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("searchBtn") : null;
        if (fallbackFocus && fallbackFocus.isConnected && fallbackFocus.focus) fallbackFocus.focus({ preventScroll: true });
      }
    }
  }
  if (typeof window.addEventListener === "function") window.addEventListener("salish:activity", function (e) {
    var d = e && e.detail;
    if (!d || d.place) return;
    if (!isCardOpenOrOpening() || !activePlaceCtx) return;
    var pred = window.SalishMapIntent && window.SalishMapIntent.pinEligibility;
    if (typeof pred !== "function") return;
    var elig = pred(activePlaceCtx, d);
    if (elig && elig.visible === false) {
      closeCard({ preserveFocus: true });
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn()) {
      var cp = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("stCondPanel") : null;
      if (cp && !cp.hidden) {
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        window.SalishReconA.closeConditions(true);
        return;
      }
    }
    if (isCardOpenOrOpening()) { closeCard(); return; }
    if (panel && !panel.hidden) { setLayersOpen(false, true); btn.focus({ preventScroll: true }); return; }
    if (!phone() && sheet && sheet.classList.contains("desk-open")) { setDeskHot(false); if (hotToggle) hotToggle.focus({ preventScroll: true }); }
  });
  // Hooks for add-on scripts (places.js, hotspots.js): the map, the shared card, padding helper, and a ready event on map load.
  window.SalishMap = map; window.SalishOpenCard = openCard; window.SalishCloseCard = closeCard; window.SalishCardPadding = cardMapPadding;
  // Start with the compact attribution folded on phones (the "i" button opens it).
  map.on("load", function () {
    if (phone()) document.querySelectorAll(".maplibregl-compact-show").forEach(function (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); });
    document.querySelectorAll(".maplibregl-ctrl-attrib a").forEach(function (a) { a.rel = "noopener noreferrer"; });
  });
  // The water picked on Home (?area=, home.js planQuery) is where the map opens and what it names: the places.geojson
  // places that carry that name (Point Defiance: Boathouse, Owen Beach, Boat Launch...), centred, with a named pin.
  // The home water (paintHome, on moveend) then follows. A name no place carries moves nothing (fail closed).
  function areaSlug(search) { var all = new URLSearchParams(search || "").getAll("area"), a = all.length === 1 ? all[0] : null; return a && /^[a-z0-9-]{2,40}$/.test(a) ? a : null; }
  function areaPlace(slug, gj) {
    var lon = 0, lat = 0, n = 0;
    ((gj && gj.features) || []).forEach(function (f) {
      var s = String((f.properties || {}).name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), c = f.geometry && f.geometry.coordinates;
      if (c && (s === slug || s.indexOf(slug + "-") === 0)) { lon += c[0]; lat += c[1]; n++; }
    });
    return n ? { name: slug.split("-").map(function (w) { return w[0].toUpperCase() + w.slice(1); }).join(" "), lon: lon / n, lat: lat / n } : null;
  }
  function pierForArea(slug, gj) {
    if (!slug || !gj || !Array.isArray(gj.features)) return null;
    var matches = [];
    gj.features.forEach(function (f) {
      if (!f || f.private === true || f.public === false) return;
      var p = f.properties;
      if (!p || p.kind !== "pier" || p.private === true || p.public === false || typeof p.name !== "string" || !p.name.trim()) return;
      var c = f.geometry && f.geometry.type === "Point" && f.geometry.coordinates;
      if (!Array.isArray(c) || c.length < 2 || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return;
      if (/\b(?:private|tribal|tribes?|marina|resort|yacht\s+club|members?\s+only)\b/i.test([p.owner || "", p.name].join(" "))) return;
      var s = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (s === slug || s.indexOf(slug + "-") === 0) matches.push("pier:" + p.name);
    });
    return matches.length === 1 ? matches[0] : null;
  }
  window.SalishArea = { slug: areaSlug, place: areaPlace, pierForArea: pierForArea };
  function coastCard(port) {
    var west = port.slug === "westport";
    var sid = west ? "9441102" : "9443090";
    var rules = "https://wdfw.wa.gov/fishing/regulations/halibut/" + (west ? "south-coast" : "north-coast");
    var tideURL = "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + sid;
    var zone = west ? "Marine Area 2 · South Coast" : "Access point for Marine Area 4 · North Coast. Check your exact fishing ground, subarea and current WDFW rules.";
    var query = new URLSearchParams(location.search);
    var parsedDate = window.SalishMapIntent && typeof window.SalishMapIntent.parseDateQuery === "function"
      ? window.SalishMapIntent.parseDateQuery(location.search) : null;
    var date = parsedDate ? (parsedDate.state === "valid" ? parsedDate.date : "") : (function () {
      var allD = query.getAll("date");
      if (allD.length !== 1) return "";
      var raw = allD[0];
      if (!/^20\d\d-\d\d-\d\d$/.test(raw)) return "";
      var dt = new Date(raw + "T00:00:00Z");
      if (!Number.isFinite(+dt) || dt.toISOString().slice(0, 10) !== raw) return "";
      var dMon = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"][dt.getUTCMonth()];
      var allM = query.getAll("month");
      if (allM.length > 1 || (allM.length === 1 && allM[0].trim().toLowerCase() !== dMon)) return "";
      return raw;
    })();
    var planned = !!date;
    var label = planned ? new Date(date + "T12:00:00Z").toLocaleDateString("en-US",
      { timeZone: "America/Los_Angeles", month: "short", day: "numeric", year: "numeric" }) : "";
    var url = new URLSearchParams({ target: "halibut", mode: "boat", activity: "boat", water: "salt", access: "boat", area: port.slug });
    if (planned) {
      url.set("date", date);
      url.set("month", ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"][Number(date.slice(5, 7)) - 1]);
    } else if (parsedDate && parsedDate.state === "unverified") {
      url.set("date_status", "unverified");
    } else {
      var allMon = query.getAll("month");
      if (allMon.length === 1 && /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/.test(allMon[0])) url.set("month", allMon[0]);
    }
    var body = '<section class="coast-plan"><button type="button" class="x" aria-label="Close card">×</button>' +
      '<p class="coast-kicker">Coastal trip</p><h2>' + esc(port.name) + '</h2><p>Town reference only. Confirm your fishing ground and its area boundary.</p>' +
      '<details' + (onceParam(query, "target") === "halibut" ? " open" : "") + '><summary>Pacific halibut</summary><p>' + zone +
      '</p><a href="' + rules + '" target="_blank" rel="noopener noreferrer">Check what’s open now at WDFW ↗</a>' +
      '<p>Check emergency changes and quota before leaving. An opening here is unconfirmed.</p>' +
      '<a href="./index.html?' + esc(url.toString()) + '">Plan a halibut trip' + (label ? ' · ' + esc(label) : '') + ' →</a>' +
      '<p>Compare a small tide swing with a long, light current in daylight. Check the current for the fishing ground separately.</p></details>' +
      '<a href="' + tideURL + '" target="_blank" rel="noopener noreferrer">' + esc(port.name) + ' tide heights · NOAA ' + sid + ' ↗</a>' +
      '<p>Port tide heights do not give offshore slack times.</p></section>';
    openCard(body, [port.lon, port.lat], {
      isMarine: true,
      preserveCamera: true,
      placeCtx: { kind: "area", id: port.slug, area: port.slug, water: "salt", access: ["boat"], reference: true }
    });
  }
  function addCoastPorts() {
    var portPin = { water: "salt", access: ["boat"], reference: true };
    ["neah-bay","westport"].forEach(function(slug){
      var p=coastTown(slug);
      if(!p)return;
      var button=document.createElement("button");
      button.type="button"; button.className="coast-pin"; button.textContent=p.name;
      button.addEventListener("click",function(e){
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("salish:town",{detail:p}));
      });
      var marker=new maplibregl.Marker({element:button,anchor:"left"}).setLngLat([p.lon,p.lat]).addTo(map);
      button.setAttribute("aria-label",p.name+" · coastal fishing and tide data");
      function show(){
        var pred = window.SalishMapIntent && window.SalishMapIntent.pinEligibility;
        var st = (window.SalishModes && window.SalishModes.get && window.SalishModes.get()) ||
          (window.SalishIntent && window.SalishIntent.read && window.SalishIntent.read().plan) || { activity: "all" };
        var elig = typeof pred === "function" ? pred(portPin, st) : { visible: true, match: "reference" };
        if (button.dataset) button.dataset.pinMatch = elig.match;
        button.hidden = !elig.visible || map.getZoom()<7;
      }
      map.on("zoomend",show);
      window.addEventListener("salish:activity", show);
      show();
    });
  }
  var openingLake = null;
  // Open the local card after listener setup, even if remote tiles never load.
  function openPortOnEntry(port, skip) {
    Promise.resolve().then(function () {
      if (skip() || activeCardRef || (opening && (!intent.current(opening) || opening.request))) return;
      window.dispatchEvent(new CustomEvent("salish:town",{detail:port}));
    });
  }
  // Local destinations have their own card. Never let a late response override a pan or a saved camera.
  function geomBounds(coords, box) {
    if (!Array.isArray(coords) || !coords.length) return box;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      if (coords[0] < box[0]) box[0] = coords[0];
      if (coords[1] < box[1]) box[1] = coords[1];
      if (coords[0] > box[2]) box[2] = coords[0];
      if (coords[1] > box[3]) box[3] = coords[1];
      return box;
    }
    for (var i = 0; i < coords.length; i++) geomBounds(coords[i], box);
    return box;
  }
  function openMarineAreaOnEntry(code, skip) {
    if (!code) return;
    var applyFeat = function (feat) {
      if (!feat || !feat.geometry || !feat.geometry.coordinates) return;
      if (skip() || camera || activeCardRef || (typeof isCardOpenOrOpening === "function" && isCardOpenOrOpening()) || (opening && (!intent.current(opening) || opening.request))) return;
      var b = geomBounds(feat.geometry.coordinates, [Infinity, Infinity, -Infinity, -Infinity]);
      if (!Number.isFinite(b[0]) || !Number.isFinite(b[1]) || !Number.isFinite(b[2]) || !Number.isFinite(b[3])) return;
      var bounds = [[b[0], b[1]], [b[2], b[3]]];
      if (map && typeof map.fitBounds === "function") {
        try {
          map.fitBounds(bounds, {
            padding: phone() ? { top: 96, bottom: 140, left: 24, right: 24 } : { top: 100, bottom: 48, left: 48, right: 48 },
            maxZoom: 11.5,
            duration: 0
          });
          return;
        } catch (e) {}
      }
      if (map && typeof map.jumpTo === "function") {
        map.jumpTo({ center: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], zoom: 10 });
      }
    };
    var tapFeat = window.SalishTap && window.SalishTap._store && window.SalishTap._store.maFeatures && window.SalishTap._store.maFeatures[code];
    if (tapFeat) { Promise.resolve().then(function () { applyFeat(tapFeat); }); return; }
    getJSON("./data/marine_areas.geojson").then(function (gj) {
      var list = (gj && Array.isArray(gj.features)) ? gj.features : [];
      var hit = list.find(function (f) { return f && f.properties && String(f.properties.area) === code; });
      applyFeat(hit);
    }).catch(function () {});
  }
  function openMappedArea(slug, cancelled) {
    var port = coastTown(slug);
    if (port) openPortOnEntry(port, cancelled);
    else if (tripPoints && tripPoints.find(slug)) openingLake = {id:slug, cancelled:cancelled};
    else if (/^ma-(?:[1-9]|1[0-3]|[28]-[12])$/.test(slug)) openMarineAreaOnEntry(slug.slice(3), cancelled);
    else return false;
    return true;
  }
  function openAreaPier(slug, gj, movedFn) {
    var q = new URLSearchParams(location.search || "");
    var planMode = (opening && opening.plan && opening.plan.mode) || onceParam(q, "mode");
    var planWater = (opening && opening.plan && opening.plan.water) || onceParam(q, "water");
    if (planMode !== "pier" || planWater === "fresh" || movedFn()) return false;
    var pierId = pierForArea(slug, gj);
    if (!pierId) return false;
    var tryOpen = function () {
      if (movedFn() || activeCardRef || (typeof isCardOpenOrOpening === "function" && isCardOpenOrOpening()) || (opening && (!intent.current(opening) || opening.request))) return;
      if (window.SalishPlaces && typeof window.SalishPlaces.openById === "function") window.SalishPlaces.openById(pierId);
    };
    if (window.SalishPlaces && typeof window.SalishPlaces.openById === "function") tryOpen();
    else {
      if (window.SalishFetch && typeof window.SalishFetch.needDetails === "function") window.SalishFetch.needDetails();
      window.addEventListener("salish:places-ready", tryOpen, { once: true });
    }
    return true;
  }
  var userPanned = false, areaCancelled = false;
  map.on("dragstart", function (e) { if (e && e.originalEvent) userPanned = true; });
  map.on("zoomstart", function (e) { if (e && e.originalEvent) userPanned = true; });
  if (typeof window.addEventListener === "function") {
    window.addEventListener("popstate", function () { areaCancelled = true; }, { once: true });
    window.addEventListener("keydown", function (e) { if (e && e.key === "Escape") areaCancelled = true; }, true);
  }
  function areaLakeCancelled() { return userPanned || areaCancelled || !!hashView || !!window.SalishOpeningWaypoint; }
  function loadPlacesJson() { return window.fetchOnce ? window.fetchOnce("./data/places.geojson") : fetch("./data/places.geojson").then(function (r) { return r.json(); }); }
  (function () {
    var slug = areaSlug(location.search);
    if (!slug) return;
    var moved = !!camera || !!hashView || !!window.SalishOpeningWaypoint;
    map.on("movestart", function (e) { if (e && e.originalEvent) moved = true; });
    if (openMappedArea(slug, areaLakeCancelled)) return;
    loadPlacesJson().then(function (gj) {
      if (areaCancelled || activeCardRef || (typeof isCardOpenOrOpening === "function" && isCardOpenOrOpening()) || (opening && (!intent.current(opening) || opening.request))) return;
      if (openAreaPier(slug, gj, function () { return moved || areaCancelled; })) return;
      var p = areaPlace(slug, gj);
      if (!p) return;
      var el = document.createElement("div"); el.className = "st-area-pin"; el.textContent = p.name;
      if (!moved) map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 11.5) });
      new maplibregl.Marker({ element: el, anchor: "left" }).setLngLat([p.lon, p.lat]).addTo(map);
      el.setAttribute("aria-label", "Picked on Home: " + p.name);
    }).catch(function () {});
  })();

  function currentState(st, now) {
    if (isFeedGeneratedInvalid(predData) || isFeedGeneratedInvalid(st)) {
      return { phase: "unknown", unknown: true, nextSlack: null, nextPeak: null, upcoming: [], speed: null, activeSlack: null };
    }
    var ev = (st && Array.isArray(st.events)) ? st.events : [];
    var evBounds = coverageBoundsFor(st, predData, "events");
    var serBounds = coverageBoundsFor(st, predData, "series");
    var sc = scanEvents(ev, now, evBounds);
    var seriesOk = covers(st && st.series_kt, now, now, serBounds);
    if (!seriesOk && sc.validCount === 0 && sc.invalidCount > 0) {
      return { phase: "unknown", unknown: true, nextSlack: null, nextPeak: null, upcoming: [], speed: null, activeSlack: null };
    }
    if (!seriesOk && !(sc.validCount > 0 && sc.minT <= now && sc.maxT >= now)) {
      return { phase: "none", unknown: false, nextSlack: null, nextPeak: null, upcoming: [], speed: null, activeSlack: null };
    }
    var prev = sc.prev, next = sc.next, nextSlack = sc.nextSlack, nextPeak = sc.nextPeak;
    // Prefer the NOAA 30-min speed series for "right now". Event lists can start
    // after the viewed moment (fetch begins near generation time), and defaulting
    // a missing previous event to slack made cards say "Slack water now" while
    // the next slack was still hours away. Never interpolate across a temporal hole.
    var speed = seriesOk ? valueAt(st.series_kt, now, serBounds)
      : (sc.holeAtNow ? null : valueAt(currentFromEvents(ev, now - HOUR, now + HOUR, evBounds), now, evBounds));
    var phase = "unknown";
    if (speed != null && Number.isFinite(speed)) {
      if (speed !== 0) phase = speed < 0 ? "ebb" : "flood";
    } else if (!sc.holeAtNow && prev) {
      if (prev.type === "flood" || prev.type === "ebb") phase = prev.type;
      else if (prev.label === "before flood") phase = "flood";
      else if (prev.label === "before ebb") phase = "ebb";
    } else if (!sc.holeAtNow && next) {
      if (next.type === "slack" && next.label === "before ebb") phase = "flood";
      else if (next.type === "slack" && next.label === "before flood") phase = "ebb";
      else if (next.type === "flood" || next.type === "ebb") phase = next.type;
    }
    // A Table 4 estimate cannot override a stronger speed in the current series.
    // The angling interval is independent of both the speed and the weak-current estimate.
    var previous = prev && prev.type === "slack" ? prev : null;
    var activeSlack = inSlackWin(nextSlack, now, evBounds) ? nextSlack
      : inSlackWin(previous, now, evBounds) ? previous : null;
    if (activeSlack && Number.isFinite(speed) && Math.abs(speed) > WEAK_KT) activeSlack = null;
    if (activeSlack) phase = "slack";
    function fishingAt(event) {
      var span = event && window.SalishSlack && window.SalishSlack.fishingWindow(event);
      return span && now >= span[0] && now <= span[1] ? event : null;
    }
    var activeFishing = fishingAt(previous) || fishingAt(nextSlack);
    var upcoming = [];
    for (var ui = 0; ui < ev.length && upcoming.length < 4; ui++) {
      if (sc.valid[ui] && sc.times[ui] > now && ev[ui].type === "slack") upcoming.push(ev[ui]);
    }
    return { phase: phase, unknown: sc.holeAtNow || phase === "unknown", nextSlack: nextSlack, nextPeak: nextPeak, speed: speed, activeSlack: activeSlack, activeFishing: activeFishing, upcoming: upcoming };
  }

  function hero(lat, lon, chipClass, chipText, title) {
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin" aria-hidden="true"></span>' +
      '<div class="title"><span class="chip ' + chipClass + '">' + chipText + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  function phraseHeadline(parts) {
    return parts.filter(Boolean).map(function (p) {
      return '<span class="big-p">' + esc(p).replace(/(\d(?:\.\d+)?)\s+(kt|ft|mph)\b/gi, "$1&nbsp;$2") + "</span>";
    }).join('<span class="big-sep" aria-hidden="true">·</span>');
  }
  // Prediction times and estimated weak flow come from the current feed.
  // The fishing window is a planning convention around a predicted turn.
  function ptDay(t) { var ms = clockMs(t); return Number.isFinite(ms) ? new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }) : ""; }
  // "12:38–1:06 PM" (one meridiem when both ends share it), "11:38 AM–12:06 PM"; a weekday only when the day changes.
  function spanPT(a, b, now) {
    var ma = clockMs(a), mb = clockMs(b);
    if (!Number.isFinite(ma) || !Number.isFinite(mb)) return "unknown";
    var da = ptDay(ma) !== ptDay(now), db = ptDay(mb) !== ptDay(ma), sa = pt(ma, da || db), sb = pt(mb, db);
    return (!db && sa.slice(-2) === sb.slice(-2) ? sa.slice(0, -3) : sa) + "–" + sb;
  }
  function slackCopy(st, s, now, dir, kt, weakKt) {
    var ev = s.activeFishing || s.nextSlack || s.activeSlack;
    if (!ev || ev.type !== "slack") return null;
    var t = parseTs(ev.time_utc);
    if (!Number.isFinite(t)) return null;
    var station = st.spot || st.station_name || "";
    var turnAt = pt(t, ptDay(t) !== ptDay(now));
    var label = ev.label === "before ebb" || ev.label === "before flood" ? " " + ev.label : "";
    var line = (t > now ? "Next slack " : "Predicted slack ") + turnAt + label;
    var sub = station ? station + " (NOAA)" : "NOAA current prediction";
    var interval = window.SalishSlack && window.SalishSlack.fishingWindow(ev);
    var fishing = interval ? "Slack fishing window · " + spanPT(interval[0], interval[1], now) + " PT" : "";
    var w = slackWin(ev);
    var weak = w ? "Estimated weak current · " + spanPT(w.a, w.b, now) + " PT" : "";
    var pop = interval ? "Fishing time runs 30 minutes either side of predicted slack. Current can still be strong." : "";
    if (w) pop += (pop ? " " : "") + "Weak current is estimated from predicted peaks using NOAA Table 4" +
      (Number.isFinite(weakKt) ? " (" + weakKt + " kt column)" : "") + ". Check the velocity curve.";
    return { line: line, sub: sub, pop: pop, fishing: fishing, weak: weak };
  }
  function predictionDepth(st) {
    return typeof st.depth_ft === "number" && isFinite(st.depth_ft) ? " at " + st.depth_ft + " ft" : " · depth unavailable";
  }
  function currentCard(id, st) {
    var now = NOW(), s = currentState(st, now);
    if (s.phase === "none") {
      var away0 = window.SalishTime && !window.SalishTime.live();
      var noUrl = "https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=" + id;
      var body0 = window.SalishState
        ? window.SalishState.box({
            kind: away0 ? "empty" : "error",
            title: "No prediction loaded for this time",
            detail: away0
              ? "NOAA current predictions cover the next 14 days. Pick a nearer day or return to now."
              : "No NOAA current prediction is loaded for this station right now.",
            retryLabel: away0 ? "Back to now" : "",
            link: { href: noUrl, label: "NOAA current predictions ↗" }
          })
        : '<div class="big">No prediction loaded for this time</div>';
      return hero(st.lat, st.lon, "slack", "NO DATA", st.spot) + '<div class="body"><div data-st-nodata="1">' + body0 + "</div>" +
        safetyHTML([{ href: noUrl, label: "NOAA current predictions" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
    }
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    var speed = s.speed != null ? s.speed : (covers(st.series_kt, now, now) ? valueAt(st.series_kt, now) : valueAt(currentFromEvents(st.events, now - HOUR, now + HOUR), now));
    var kt = speed != null && isFinite(speed) ? Math.abs(speed) : null;
    var away = window.SalishTime && !window.SalishTime.live();
    var headParts = [], chip = s.phase, chipText = s.phase.toUpperCase();
    var flowWord = s.phase === "flood" ? "↗ Flooding" : "↘ Ebbing";
    var dirTxt = dir != null ? " toward " + compass(dir) + " (" + Math.round(dir) + "°)" : "";
    if (s.phase === "unknown") {
      chip = "none"; chipText = "UNKNOWN";
      headParts.push("Current unknown");
    } else if (s.phase === "slack") {
      chipText = "WEAK";
      headParts.push("Estimated weak current");
      if (kt != null) headParts.push(kt.toFixed(1) + " kt");
    } else if (kt != null && kt < WEAK_KT) {
      chipText = "WEAK";
      headParts.push("Weak current");
      headParts.push(flowWord + dirTxt);
      headParts.push(kt.toFixed(1) + " kt");
    } else {
      headParts.push(flowWord + dirTxt);
      if (kt != null) headParts.push(kt.toFixed(1) + " kt");
    }
    var headHTML = phraseHeadline(headParts);
    var sc = slackCopy(st, s, now, dir, kt, predData && predData.slack_window && predData.slack_window.weak_kt);
    var tideNear = nearestTide(st.lat, st.lon), win = "", nt = tideNear && nextTurn(tideNear, now);
    if (nt) {
      // Between NOAA extremes the predicted height moves one way: toward the next high it rises, toward the next low it falls.
      var te = parseTs(nt.time_utc), tg = tideTag(tideNear.events, nt);
      var tideDir = nt.type === "high" ? "↑ Rising" : "↓ Falling";
      // The height right now is printed only where NOAA publishes one (a 30-minute series covering the moment).
      var tideSerBounds = coverageBoundsFor(tideNear, predData, "series");
      var curH = tideNear.series_ft && covers(tideNear.series_ft, now, now, tideSerBounds) ? valueAt(tideNear.series_ft, now, tideSerBounds) : null;
      var statePrefix = tideDir + (curH != null ? " " + (curH >= 0 ? "+" : "") + curH.toFixed(1) + " ft MLLW · " : " · ");
      var lagNote = "NOAA CO-OPS predictions";
      if (s.nextSlack && Number.isFinite(te)) {
        var ts = parseTs(s.nextSlack.time_utc), dm = Number.isFinite(ts) ? Math.round(Math.abs(ts - te) / 60000) : Infinity;
        if (dm <= 240) lagNote = (dm < 1 ? "Slack matches tide turn" : "Slack " + dm + " min " + (ts > te ? "after" : "before") + " tide turn") + " · NOAA CO-OPS";
      }
      win = '<div class="slackbox tidewin"><b>Next tide · ' + esc(tideNear.name) + "</b>" +
        "<span>" + esc(statePrefix + (TIDE_WORD[tg] || tg) + " " + nt.height_ft_mllw.toFixed(1) + " ft MLLW at " + pt(te)) + "</span><small>" + esc(lagNote) + "</small></div>";
    }
    var peak = s.nextPeak && typeof s.nextPeak.speed_kt === "number" && Number.isFinite(s.nextPeak.speed_kt)
      ? "Strongest next · " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc) : "";
    return hero(st.lat, st.lon, chip, chipText, st.spot) +
      '<div class="body rb-body"><div class="rb-tier1"><h4 class="rb-tag">Predicted current<span>NOAA CO-OPS' + esc(predictionDepth(st)) + '</span></h4>' +
      '<div class="big">' + headHTML + "</div>" +
      (sc ? '<ul class="rb-now slk"><li><span class="slk-l">' + esc(sc.line) + "</span>" +
        (sc.pop ? '<details class="tkey slk-q"><summary aria-label="Where the slack window comes from">(?)</summary><p>' + esc(sc.pop) + "</p></details>" : "") +
        (sc.fishing ? '<small class="slk-s">' + esc(sc.fishing) + "</small>" : "") +
        (sc.weak ? '<small class="slk-s">' + esc(sc.weak) + "</small>" : "") +
        (sc.sub ? '<small class="slk-s">' + esc(sc.sub) + "</small>" : "") + "</li></ul>" : "") + win + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Current curve<span>Flood / Ebb</span></h4>' +
      '<div class="card-tchart" data-current-chart>' + currentHeroChart(st, now, chartWidthFor("card")) + "</div></div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Wind vs current</h4><section class="chop" data-chop><p class="chop-v">Checking the NWS hourly wind for this spot…</p></section></div>' +
      '<div class="rb-slot"><h4 class="rb-tag">Upcoming slacks</h4><div class="pills">' + s.upcoming.map(function (e) { return '<span class="pill2"><b>' + esc(pt(e.time_utc, true)) + "</b>" + esc(e.label) + "</span>"; }).join("") + "</div>" +
      (peak ? '<p class="sub">' + esc(peak) + "</p>" : "") + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">When &amp; go</h4><div data-rb-emergency-host></div><div class="rb-acts">' +
      '<button type="button" class="rb-btn boat-gpx">Send to my boat</button>' +
      '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a>' +
      '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
      '</div><span class="boat-ok rb-fb" role="status" hidden></span></div>' +
      safetyHTML([
        { href: "https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=" + id, label: "NOAA current predictions · " + st.station_name },
        { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA tide predictions" },
        { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" },
        { href: "https://www.sportfishingbc.com/threads/halibut-fishing-help.98814/", label: "Halibut and small-swing notes" },
        { href: "https://www.spokesman.com/stories/2007/apr/19/theres-hope-for-getting-a-halibut/", label: "Halibut slack-tide notes" },
        { href: "https://northwestfishingreports.com/Articles/Details/545", label: "Slack-window notes (Fakkema 2014)" },
        { href: "https://www.nwyachting.com/?p=27184", label: "Slack-window notes" }
      ]) + "</div>";
  }

  var currentEls = {}, openCurrent = null, openWind = null, lastSlackId = null, predData = null;
  function paintMarker(id) {
    var st = predData.currents[id], el = currentEls[id], s = currentState(st, NOW());
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    // classList, not className: MapLibre's own marker classes must survive (painted after addTo).
    el.classList.remove("flood", "ebb", "slack", "none");
    el.classList.add("mk", s.phase === "unknown" ? "none" : s.phase);
    el.setAttribute("aria-label", st.spot + " current station, " + (s.phase === "none" ? "no prediction loaded" : s.phase === "unknown" ? "predicted current unknown" : "predicted " + s.phase + predictionDepth(st)));
    el.innerHTML = (s.phase === "none" || s.phase === "unknown")
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="19" text-anchor="middle" font-size="20" font-weight="700" fill="currentColor">?</text></svg>'
      : dir == null ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>' : arrow(dir);
  }
  function stationBtn(id, label) {
    return '<button type="button" class="tap-link" data-tap-station="' + esc(id) + '" aria-label="Open ' + esc(label) + ' station card">' + esc(label) + "</button>";
  }
  function paintTideAnswer(tide, now) {
    var el = document.getElementById("tideAnswer");
    if (!el) return;
    if (!tide || tide.status !== "ok" || !inRange(tide.events, now, tide.series_ft, coverageBoundsFor(tide, predData, "events"), coverageBoundsFor(tide, predData, "series"))) { el.hidden = true; el.textContent = ""; return; }
    var nt = nextTurn(tide, now);
    if (!nt) { el.hidden = true; el.textContent = ""; return; }
    var te = parseTs(nt.time_utc), tg = tideTag(tide.events, nt);
    if (!Number.isFinite(te)) { el.hidden = true; el.textContent = ""; return; }
    var parts = ["Predicted tide turn " + pt(te) + " · " + (TIDE_WORD[tg] || tg) + " " + nt.height_ft_mllw.toFixed(1) + " ft MLLW"];
    var all = exchanges(tide.events), curEx = all.filter(function (e) { return e.tb >= now && e.t <= te; })[0];
    if (curEx) {
      var sk = swingKind(curEx, all, now);
      if (sk) parts.push(sk + " swing");
    }
    var w = window.SalishWeather && window.SalishWeather.day ? window.SalishWeather.day() : null;
    var windTxt = w && window.SalishWeather && window.SalishWeather.formatWind
      ? window.SalishWeather.formatWind(w)
      : (w && w.wlo != null && (!w.degraded || w.asOf) ? (w.wdir ? w.wdir + " " : "") + (w.wlo === w.whi ? w.wlo : w.wlo + "–" + w.whi) + " kt" + (w.degraded && w.asOf ? " (saved " + w.asOf + ")" : "") : "");
    if (windTxt) parts.push("NWS forecast " + windTxt); // a forecast, never read as part of NOAA's prediction
    el.textContent = parts.join(" · ");
    el.hidden = false;
  }
  function slackRow(id) {
    var st = predData.currents[id], s = currentState(st, NOW());
    lastSlackId = id;
    var el = document.getElementById("slackNow");
    if (!el) return;
    el.innerHTML = stationBtn(id, st.spot) + ": " + esc(s.phase === "none" ? "no prediction loaded" : s.nextSlack ? pt(s.nextSlack.time_utc) + " (" + s.nextSlack.label + ")" : s.unknown ? "unknown" : "none soon");
  }
  function nearestCurrent(lat, lon) {
    return stationPair({lat:lat,lon:lon}).current;
  }
  function paintHome() {
    if (bootRows) refreshBootRows();
    if (typeof statewideOverview !== "undefined" && statewideOverview) {
      window.SalishHome = null;
      if (typeof renderOverviewPrompt === "function") renderOverviewPrompt();
      return;
    }
    var selOv = typeof selectedOverviewTarget !== "undefined" ? selectedOverviewTarget : null;
    if (!predData && !activeCardRef && !selOv) return;
    var point = waterPoint();
    var homeInland = !selOv && !activeCardRef && typeof savedView !== "undefined" && savedView && savedView.inlandName &&
      Math.abs(point.lon - savedView.center[0]) < 0.001 && Math.abs(point.lat - savedView.center[1]) < 0.001;
    var inlandTarget = homeInland || point.kind === "water" || !!(selOv && selOv.is_marine !== true) || point.lon > -121.0;
    if (inlandTarget) {
      var homeElIn = document.getElementById("homeWater");
      if (homeElIn) homeElIn.textContent = (selOv && selOv.name) || (homeInland && savedView.inlandName) || "Freshwater";
      lastSlackId = null;
      var slackIn = document.getElementById("slackNow");
      if (slackIn) slackIn.textContent = "Not applicable";
      var tideLabIn = document.getElementById("tideLab");
      if (tideLabIn) tideLabIn.textContent = "Tide";
      var tideIn = document.getElementById("tideNow");
      if (tideIn) tideIn.textContent = "Not applicable (freshwater)";
      var ansIn = document.getElementById("tideAnswer");
      if (ansIn) { ansIn.hidden = true; ansIn.textContent = ""; }
      var chartIn = document.getElementById("tideChart");
      if (chartIn) chartIn.innerHTML = "";
      showMoon();
      window.SalishHome = { id: null, name: (selOv && selOv.name) || "", lat: point.lat, lon: point.lon, tide: null, inland: true, marine: false };
      try { window.dispatchEvent(new CustomEvent("salish:home", { detail: window.SalishHome })); } catch (e) { /* old browser */ }
      return;
    }
    var pair = stationPair(point), near = pair.current;
    var isFreshwater = point.kind === "water";
    var homeEl = document.getElementById("homeWater");
    if (homeEl) homeEl.textContent = isFreshwater ? "Freshwater" : "No local current station";
    if (near) {
      if (homeEl) homeEl.innerHTML = stationBtn(near.id, near.st.spot);
      slackRow(near.id);
    } else {
      lastSlackId = null;
      var slack = document.getElementById("slackNow");
      if (slack) slack.textContent = isFreshwater ? "Not applicable" : "Unavailable right now";
    }
    showTide(predData, pair);
    showMoon();
    var homeObj = { id: near && near.id, name: near && near.st.spot, lat: point.lat, lon: point.lon,
      tide: pair.tide && pair.tide.st.name };
    if (isFreshwater) {
      homeObj.inland = true;
      homeObj.marine = false;
    } else if (near || (pair && pair.tide)) {
      homeObj.inland = false;
      homeObj.marine = true;
    }
    window.SalishHome = homeObj;
    try { window.dispatchEvent(new CustomEvent("salish:home", { detail: window.SalishHome })); } catch (e) { /* old browser */ }
  }
  function showCurrent(id, preserveCamera) {
    if (!predData || !predData.currents || !Object.prototype.hasOwnProperty.call(predData.currents, id)) return false;
    var st = predData.currents[id];
    if (!st || st.status !== "ok" || st.private === true || st.public === false ||
        !Number.isFinite(st.lat) || !Number.isFinite(st.lon)) return false;
    var ref = cleanCardRef({ kind: "station", id: id });
    if (!ref) return false;
    openCard(currentCard(ref.id, st), [st.lon, st.lat], {
      ref: ref,
      placeCtx: { kind: "station", id: ref.id, water: "salt", access: ["boat", "shore", "crab"] },
      preserveCamera: preserveCamera === true,
      isMarine: true
    });
    var openSeq = cardAnimToken;
    openCurrent = ref.id;
    wireCurrent(ref.id, openSeq);
    if (window.SalishEmergency && window.SalishEmergency.hydrateReconCard) {
      var stMa = ({ PUG1606: "9", PCT1496: "9", PUG1509: "10", PUG1515: "10" })[ref.id] || "";
      window.SalishEmergency.hydrateReconCard(card, { kind: "station", id: "station:" + ref.id, marineArea: stMa, name: st.spot }, function () {
        return openCurrent === ref.id && cardAnimToken === openSeq && isCardOpenOrOpening();
      });
    }
    return true;
  }
  restorePublicCard("station", function (id, wanted) {
    function reopen() {
      if (wanted() && predData && predData.currents && Object.prototype.hasOwnProperty.call(predData.currents, id)) {
        showCurrent(id, true);
      }
    }
    if (predData) reopen();
    else window.addEventListener("salish:predictions", reopen, { once: true });
  });

  // ---- spot card extras: chop state and "Send to my boat" ----
  function angDiff(a, b) { return Math.abs(((a - b) % 360 + 540) % 360 - 180); }
  var chopSeq = 0;
  function fillChop(id, expectedOpenSeq) {
    var st = predData && predData.currents[id], box = card.querySelector("[data-chop]");
    if (!st || !box) return;
    var v = box.querySelector(".chop-v"), t = NOW(), my = ++chopSeq, openSeq = expectedOpenSeq != null ? expectedOpenSeq : cardAnimToken, W = window.SalishWeather;
    if (!W || !W.hours) { v.textContent = "Wind forecast not loaded. Check weather.gov/sew or VHF weather before you go."; return; }
    var slow = setTimeout(function () { if (my === chopSeq && cardAnimToken === openSeq && isCardOpenOrOpening() && box.isConnected && !box.dataset.done) v.textContent = "Still waiting for the NWS hourly wind (weak signal?). Check VHF weather before you go."; }, 3000);
    W.hours(st.lat, st.lon, card).then(function (r) {
      clearTimeout(slow);
      if (my !== chopSeq || cardAnimToken !== openSeq || !isCardOpenOrOpening() || !box.isConnected) return;
      box.dataset.done = "1";
      var h = (r.hours || []).filter(function (x) { return Math.abs(x.t - t) <= 90 * 60000; }).sort(function (a, b) { return Math.abs(a.t - t) - Math.abs(b.t - t); })[0];
      if (!h || h.kt == null || h.dir == null) { v.textContent = "No NWS wind for this hour (the forecast reaches about 7 days)."; return; }
      var s = currentState(st, t), cdir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
      var spd = s.speed;
      var kt = spd == null ? null : Math.abs(spd), verdict, cls = "";
      if (s.phase === "unknown" || s.phase === "none") verdict = "Current unknown for this time";
      else if (s.phase === "slack") verdict = "Estimated weak current. Check local chop.";
      else if (!Number.isFinite(cdir)) verdict = "Current direction unavailable. Wind against current unknown.";
      else if (kt != null && kt <= WEAK_KT) verdict = "Weak current (" + kt.toFixed(1) + " kt). Check local chop.";
      else if (angDiff(h.dir, cdir) <= 60) { cls = h.kt >= 6 ? "opp" : ""; verdict = h.kt >= 6 ? "Wind against tide: expect steeper, shorter chop" : "Wind against tide, but light (" + h.kt + " kt): little chop"; }
      else if (angDiff((h.dir + 180) % 360, cdir) <= 60) verdict = "Wind with tide: flatter than the wind alone suggests";
      else verdict = "Cross wind: wind and current not opposed";
      var wl = "Wind from " + compass(h.dir) + " (" + Math.round(h.dir) + "°) " + h.kt + " kt" + (h.gust != null ? ", gusts " + h.gust + " kt" : "") + " · NWS " + esc(r.office || "") + " hourly for " + esc(pt(h.t)) + " PT" + (r.degraded && r.asOf ? " (saved " + esc(r.asOf) + ")" : r.updated ? " (updated " + esc(pt(r.updated, true)) + ")" : "");
      var flow = s.phase === "slack" ? "estimated weak current" :
        s.phase === "ebb" || s.phase === "flood" ? s.phase + (Number.isFinite(cdir) ? " toward " + compass(cdir) : "") : "unknown";
      var cl = "Current: " + flow + (kt != null ? " · " + kt.toFixed(1) + " kt" : "") + " · NOAA current station";
      box.className = "chop " + cls;
      v.innerHTML = "<b>" + esc(verdict) + "</b><small>" + wl + "</small><small>" + cl + "</small><small>\"Against\" = the wind comes from within ±60° of the way the current runs.</small>";
    }).catch(function () {
      clearTimeout(slow);
      if (my === chopSeq && cardAnimToken === openSeq && isCardOpenOrOpening() && box.isConnected) v.innerHTML = 'Wind forecast unavailable. Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov/sew ↗</a> or VHF weather.';
    });
  }
  function gpxDownload(name, lat, lon, desc, file) {
    var x = function (s) { return String(s).replace(/[<>&'"]/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]; }); };
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      '  <wpt lat="' + lat.toFixed(6) + '" lon="' + lon.toFixed(6) + '">\n    <time>' + new Date().toISOString() + "</time>\n    <name>" + x(name) + "</name>\n    <desc>" + x(desc) + "</desc>\n    <sym>Fishing Area</sym>\n  </wpt>\n</gpx>\n";
    var url = URL.createObjectURL(new Blob([doc], { type: "application/gpx+xml" })), a = document.createElement("a");
    a.href = url; a.download = file + ".gpx"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function wireCurrent(id, expectedOpenSeq) {
    var st = predData && predData.currents[id], b = card.querySelector(".boat-gpx"), ok = card.querySelector(".boat-ok");
    if (st && b) b.addEventListener("click", function () {
      gpxDownload(st.spot, st.lat, st.lon, "NOAA current station " + st.station_name + " (" + id + "). Planning only — not for navigation.", String(st.spot).replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-") || id);
      if (ok) { ok.textContent = "✓ GPX saved · planning only"; ok.hidden = false; setTimeout(function () { ok.hidden = true; }, 4000); }
    });
    fillChop(id, expectedOpenSeq);
  }

  // ---- markers: small, monochrome, clustered when they would touch on screen ----
  // Currents and wind stations follow their switches and require their own feeds.
  var groups = { currents: { on: true, items: [], cl: [] }, wind: { on: false, items: [], cl: [], obs: null } };
  var CL_PX = 52;
  // Currents and wind cluster independently. West Point's stations are only
  // a few pixels apart at the opening zoom. Keep the current on its surveyed
  // position and offset only the wind button, never its source coordinates.
  function separateWindTargets(currents, wind) {
    var taken = currents.slice(), gap = 46; // 44px hit areas plus rounding
    wind.forEach(function (pin) {
      function overlaps(other) {
        return Math.abs(pin.x - other.x) < gap && Math.abs(pin.y - other.y) < gap;
      }
      var near = taken.filter(overlaps);
      var point = pin;
      if (near.length) {
        var choices = [];
        near.forEach(function (p) {
          [-gap, gap].forEach(function (d) {
            choices.push({x:p.x + d,y:pin.y}, {x:pin.x,y:p.y + d});
          });
        });
        var best = Infinity;
        choices.forEach(function (q) {
          var cost = Math.hypot(q.x - pin.x, q.y - pin.y);
          taken.forEach(function (p) {
            if (Math.abs(q.x - p.x) < gap - 0.01 && Math.abs(q.y - p.y) < gap - 0.01) cost += 100;
          });
          if (cost < best) { point = q; best = cost; }
        });
      }
      taken.push(point);
      var dx = Math.round(point.x - pin.x), dy = Math.round(point.y - pin.y);
      var old = pin.marker.getOffset();
      if (old.x !== dx || old.y !== dy) {
        pin.marker.setOffset([dx, dy]);
        var el = pin.marker.getElement && pin.marker.getElement();
        if (el) {
          el.style.setProperty("--wind-link", Math.hypot(dx, dy) + "px");
          el.style.setProperty("--wind-heading", Math.atan2(-dy, -dx) + "rad");
        }
      }
    });
  }
  function recluster() {
    var z = (map && typeof map.getZoom === "function") ? map.getZoom() : 9;
    var clRadius = z < 9 ? 64 : CL_PX;
    var visible = { currents: [], wind: [] };
    Object.keys(groups).forEach(function (g) {
      var G = groups[g];
      G.cl.forEach(function (m) { m.remove(); }); G.cl = [];
      if (statewideOverview || !G.on) { G.items.forEach(function (it) { it.el.style.display = "none"; }); return; }
      var pts = G.items.map(function (it) { var p = map.project(it.ll); return { it: it, x: p.x, y: p.y, used: false }; }), clusters = [];
      pts.forEach(function (p) {
        if (p.used) return;
        var c = [p]; p.used = true;
        pts.forEach(function (q) { if (!q.used && Math.hypot(q.x - p.x, q.y - p.y) < clRadius) { q.used = true; c.push(q); } });
        clusters.push(c);
      });
      clusters.forEach(function (c) {
        if (c.length === 1) {
          c[0].it.el.style.display = "";
          visible[g].push({x:c[0].x, y:c[0].y, marker:c[0].it.marker});
          return;
        }
        c.forEach(function (p) { p.it.el.style.display = "none"; });
        var lon = 0, lat = 0, b = new maplibregl.LngLatBounds();
        c.forEach(function (p) { lon += p.it.ll[0]; lat += p.it.ll[1]; b.extend(p.it.ll); });
        var el = document.createElement("button");
        el.type = "button"; el.className = "mk cl" + (g === "wind" ? " wind" : "");
        el.textContent = c.length;
        var label = c.length + (g === "wind" ? " wind stations: " : " current stations: ") + c.map(function (p) { return p.it.name; }).join(", ") + ". Zoom in";
        el.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (map.getZoom() >= 14) { c[0].it.el.click(); return; }
          map.fitBounds(b, { padding: 96, maxZoom: Math.max(map.getZoom() + 2, 11), duration: animMs(600) });
        });
        var m = new maplibregl.Marker({ element: el }).setLngLat([lon / c.length, lat / c.length]).addTo(map);
        el.setAttribute("aria-label", label); // after addTo: MapLibre labels every marker "Map marker"
        G.cl.push(m);
        var at = map.project([lon / c.length, lat / c.length]);
        visible[g].push({x:at.x, y:at.y, marker:m});
      });
    });
    separateWindTargets(visible.currents, visible.wind);
  }
  var reclusterSoon = (function () { var q = 0; return function () { if (!q) q = requestAnimationFrame(function () { q = 0; recluster(); }); }; })();
  map.on("zoomend", reclusterSoon);
  map.on("rotateend", reclusterSoon);
  map.on("pitchend", reclusterSoon);
  map.on("resize", reclusterSoon);
  function setGroup(g, on) {
    var G = groups[g];
    if (!G) return;
    G.on = !!on;
    if (g === "wind") {
      if (on && !G.items.length && G.obs) mountWind(G.obs);
      if (!on) { G.items.forEach(function (it) { it.marker.remove(); }); G.items = []; }
    }
    markers[g] = G.items.map(function (it) { return it.marker; });
    recluster();
  }
  function addCurrents(pred) {
    if (!pred || !pred.currents) return;
    groups.currents.items.forEach(function (it) { it.marker.remove(); });
    groups.currents.items = [];
    currentEls = {};
    markers.currents = [];
    predData = pred;
    Object.keys(pred.currents).forEach(function (id) {
      var st = pred.currents[id];
      if (!st || st.lat == null || st.lon == null || st.status !== "ok" || !Array.isArray(st.events) || !st.events.length) return;
      var el = currentEls[id] = document.createElement("button");
      el.type = "button";
      el.addEventListener("click", function (ev) { ev.stopPropagation(); showCurrent(id); });
      var m = new maplibregl.Marker({ element: el }).setLngLat([st.lon, st.lat]).addTo(map);
      paintMarker(id); // after addTo: MapLibre labels every marker "Map marker"
      markers.currents.push(m);
      groups.currents.items.push({ ll: [st.lon, st.lat], el: el, marker: m, name: st.spot });
    });
    recluster();
  }

  // Canonical tide source of truth (sheet, Recon Brief cards, launch ramps).
  // What NOAA publishes for a tide station: every station's high and low times and heights, but 30-minute heights for a
  // harmonic station only (Seattle, Port Townsend, Tacoma), not for a subordinate one (Edmonds, Union, Olympia)
  // whose tide NOAA gives as offsets from a reference station. So `h`, the height right now, is NOAA's own only while
  // the 30-minute series covers the moment. Between NOAA's extremes the curve on the charts is a drawn approximation
  // (APPROX; measured against NOAA's heights it runs 0.6 to 0.9 ft off one hour in ten): a height from it is never
  // printed as a reading, and the line says what the tide is doing in NOAA's own extremes instead.
  function tideInfoFor(id, st, nm, t) {
    if (!st || st.status !== "ok") return null;
    if (isFeedGeneratedInvalid(predData) || isFeedGeneratedInvalid(st)) {
      return {
        id: id, name: st.name || "NOAA", nm: nm, h: null, st: st, next: null, prev: null,
        unknown: true, nextLabel: "", nextTime: "", stale: false, asOf: "",
        sourceUrl: id ? "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + encodeURIComponent(id) : ""
      };
    }
    var evBounds = coverageBoundsFor(st, predData, "events");
    var serBounds = coverageBoundsFor(st, predData, "series");
    var seriesOk = covers(st.series_ft, t, t, serBounds);
    var sc = scanEvents(st.events, t, evBounds);
    if (!seriesOk && sc.validCount === 0 && sc.invalidCount > 0) {
      return {
        id: id, name: st.name || "NOAA", nm: nm, h: null, st: st, next: null, prev: null,
        unknown: true, nextLabel: "", nextTime: "", stale: false, asOf: "",
        sourceUrl: id ? "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + encodeURIComponent(id) : ""
      };
    }
    if (!seriesOk && !(sc.validCount > 0 && sc.minT <= t && sc.maxT >= t)) return null;
    var h = null;
    if (seriesOk) {
      h = valueAt(st.series_ft, t, serBounds);
      if (h == null) return null;
    }
    var next = sc.next && Number.isFinite(strictNum(sc.next.height_ft_mllw)) ? sc.next : null;
    var prev = sc.prev && Number.isFinite(strictNum(sc.prev.height_ft_mllw)) ? sc.prev : null;
    var gen = predData && predData.generated_utc ? parseTs(predData.generated_utc) : NaN;
    var stale = Number.isFinite(gen) && (Date.now() - gen > 24 * HOUR);
    return {
      id: id, name: st.name || "NOAA", nm: nm, h: h, st: st, next: next, prev: prev,
      unknown: sc.holeAtNow || (h == null && !next && !prev),
      nextLabel: next ? TIDE_WORD[tideTag(st.events, next)] : "",
      nextTime: next ? pt(next.time_utc) : "",
      stale: stale, asOf: stale ? pt(gen, true) : "",
      sourceUrl: id ? "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + encodeURIComponent(id) : ""
    };
  }
  function tideAt(lat, lon, opts) {
    opts = opts || {};
    var ts = (predData && predData.tides) || {};
    if (String(opts.marineArea || "") === "12") return null; // Hood Canal: distinct sill/phase, never borrow Sound stations
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var best = null, maxNm = opts.maxNm != null ? opts.maxNm : Infinity;
    Object.keys(ts).forEach(function (k) {
      var st = ts[k];
      if (!st || st.status !== "ok" || !st.events || st.lat == null || st.lon == null) return;
      var dy = (st.lat - lat) * 60, dx = (st.lon - lon) * 60 * Math.cos(lat * Math.PI / 180), nm = Math.hypot(dx, dy);
      if (nm <= maxNm && (!best || nm < best.nm)) best = { id: k, st: st, nm: nm };
    });
    return best ? tideInfoFor(best.id, best.st, best.nm, opts.timeMs != null ? opts.timeMs : NOW()) : null;
  }
  // The tide between two of NOAA's extremes, in NOAA's own numbers: "Rising to HH 12.5 ft at 3:22 PM".
  function tideTagText(info, e) { return TIDE_WORD[tideTag(info.st.events, e)] || e.type; }
  function tideTurn(info, compact) {
    var n = info.next;
    if (!n) {
      if (info.unknown) return "unknown";
      return info.prev ? tideTagText(info, info.prev) + " " + info.prev.height_ft_mllw.toFixed(1) + " ft" : "";
    }
    return (n.type === "high" ? "Rising" : "Falling") + " to " + tideTagText(info, n) + " " + n.height_ft_mllw.toFixed(1) + " ft" +
      (compact ? " " : " at ") + info.nextTime;
  }
  function formatTideNow(info, live) {
    if (!info) return "";
    var isL = live != null ? live : (!window.SalishTime || window.SalishTime.live());
    var note = info.stale && info.asOf ? " (predictions from " + info.asOf + ")" : "";
    if (info.h != null) {
      var nxt = info.next ? " · " + info.nextLabel + " " + info.next.height_ft_mllw.toFixed(1) + " ft at " + info.nextTime : "";
      return info.h.toFixed(1) + " ft MLLW" + (isL ? " now" : "") + nxt + note;
    }
    return tideTurn(info) + note;
  }
  function formatTideCompact(info) {
    if (!info) return "";
    var note = info.stale && info.asOf ? " (predictions from " + info.asOf + ")" : "";
    if (info.h != null) {
      return "Tide · " + info.name + " " + info.h.toFixed(1) + " ft MLLW" + (info.next ? " · " + info.nextLabel + " " + info.nextTime : "") + note;
    }
    return "Tide · " + info.name + " " + tideTurn(info, true) + note;
  }
  // `turn`: the tide between NOAA's extremes in NOAA's own words, for a reader that has no height to compare ("Rising to higher high 12.5 ft at 3:22 PM").
  window.SalishTide = { at: tideAt, formatNow: formatTideNow, formatCompact: formatTideCompact, turn: tideTurn };

  function showTide(pred, homeSt) {
    var pair = homeSt || stationPair(waterPoint());
    var st = pair.current && pair.current.st;
    var t = pair.tide && pair.tide.st, out = document.getElementById("tideNow");
    var lab = document.getElementById("tideLab"), asOfRow = document.getElementById("bootAsOfRow"), asOfEl = document.getElementById("bootAsOf");
    if (lab) lab.textContent = t && t.name ? "Tide · " + t.name : "Tide";
    var predInvalid = isFeedGeneratedInvalid(pred) || isFeedGeneratedInvalid(t);
    var predGen = pred && pred.generated_utc ? parseTs(pred.generated_utc) : NaN;
    var predStale = predInvalid || !!(pred && pred.__fromCache) || (Number.isFinite(predGen) && (Date.now() - predGen > 24 * HOUR));
    bootStale = predStale;
    if (asOfRow && asOfEl) {
      asOfRow.hidden = !predStale;
      if (predStale) asOfEl.textContent = predInvalid ? "Stale predictions · unknown" : "Stale predictions" + (Number.isFinite(predGen) ? " · " + pt(predGen, true) : "");
    }
    if (!t || t.status !== "ok") { document.getElementById("tideChart").innerHTML = ""; out.textContent = "Unavailable right now"; paintTideAnswer(null, NOW()); return; }
    var now = NOW();
    var evBounds = coverageBoundsFor(t, pred, "events"), serBounds = coverageBoundsFor(t, pred, "series");
    var sc = scanEvents(t.events, now, evBounds);
    if (predInvalid || !inRange(t.events, now, t.series_ft, evBounds, serBounds)) {
      out.textContent = (predInvalid || (sc.validCount === 0 && sc.invalidCount > 0)) ? "Tide unknown" : "No prediction loaded for this day";
      document.getElementById("tideChart").innerHTML = "";
      paintTideAnswer(null, now);
      return;
    }
    var info = tideInfoFor(t.id || "", t, 0, now);
    out.textContent = info ? formatTideNow(info) : "Unavailable right now";
    document.getElementById("tideChart").innerHTML = tideChart(t, now, st) + swingsHTML(t, now) + TIDE_KEY;
    paintTideAnswer(t, now);
  }
  function showDefaultSlack(pred) {
    if (lastSlackId) return;
    var now = NOW(), best = null, sawUnknown = false;
    Object.keys((pred && pred.currents) || {}).forEach(function (id) {
      var st = pred.currents[id];
      if (!st || st.status !== "ok") return;
      var s = currentState(st, now);
      if (s.unknown) sawUnknown = true;
      if (!s.nextSlack) return;
      var t = parseTs(s.nextSlack.time_utc);
      if (!Number.isFinite(t)) return;
      if (!best || t < best.t) best = { t: t, st: st, slack: s.nextSlack };
    });
    var el = document.getElementById("slackNow");
    if (!el) return;
    if (!best) { el.textContent = sawUnknown ? "Slack unknown" : "No upcoming slack in the loaded predictions"; return; }
    el.textContent = best.st.spot + ": " + pt(best.slack.time_utc, true) + (best.slack.label ? " (" + best.slack.label + ")" : "") +
      (bootStale && bootData ? " · as of " + (bootData.as_of || "") : "");
  }

  // ---- wind (markers mount only while Layers > Live wind is on) ----
  function isPlainWindObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v) && Object.prototype.toString.call(v) === "[object Object]";
  }
  function isValidWindFeed(obs) {
    return isPlainWindObj(obs) && isPlainWindObj(obs.stations);
  }
  function reconcileWindFeed(incoming, prev, nowMs, prevDegraded) {
    if (!isValidWindFeed(incoming)) return { invalid: true };
    var skewMs = 5 * 60000;
    var tsParse = typeof window !== "undefined" && window.SalishTime && typeof window.SalishTime.parse === "function" ? window.SalishTime.parse : (typeof parseTs === "function" ? parseTs : Date.parse);
    var inBuilt = tsParse(incoming.generated_utc || "");
    if (Number.isFinite(inBuilt) && inBuilt > nowMs + skewMs) return { rejectedFuture: true };
    if (Number.isFinite(inBuilt) && windBuiltHw > 0 && inBuilt < windBuiltHw) return { olderFeed: true };
    var inCached = !!incoming.__fromCache;
    var prevEnvCached = !!(prev && prev.__fromCache);
    var prevEnvDeg = !!(prevDegraded || (prev && prev.__degraded));
    var nextStations = {}, acceptedAny = false, regressedAny = false;
    var prevStations = isValidWindFeed(prev) ? prev.stations : null;
    Object.keys(incoming.stations).forEach(function (id) {
      var inSt = incoming.stations[id];
      var prevSt = prevStations && Object.prototype.hasOwnProperty.call(prevStations, id) ? prevStations[id] : null;
      var mountable = isPlainWindObj(inSt) && typeof inSt.lat === "number" && Number.isFinite(inSt.lat) && typeof inSt.lon === "number" && Number.isFinite(inSt.lon);
      if (!mountable || inSt.status !== "ok" || typeof inSt.wind_kt !== "number" || !Number.isFinite(inSt.wind_kt) || inSt.wind_kt < 0) {
        nextStations[id] = isPlainWindObj(inSt) ? Object.assign({}, inSt, { __fromCache: inCached, __degraded: false, __rejectedFuture: false }) : inSt;
        return;
      }
      var inObsMs = tsParse(inSt.observed_utc || "");
      if (!Number.isFinite(inObsMs) || inObsMs > nowMs + skewMs || (Number.isFinite(inBuilt) && inObsMs > inBuilt)) {
        nextStations[id] = Object.assign({}, inSt, { __fromCache: inCached, __rejectedFuture: true });
        return;
      }
      var hwMs = windStationHw[id] || 0;
      if (hwMs > 0 && inObsMs < hwMs) {
        regressedAny = true;
        if (isPlainWindObj(prevSt) && !prevSt.__rejectedFuture) {
          var rowCached = !!(prevSt.__fromCache || prevEnvCached || inCached);
          var rowDeg = !!(prevSt.__degraded || prevEnvDeg);
          nextStations[id] = Object.assign({}, prevSt, { __fromCache: rowCached, __degraded: rowDeg });
        }
        return;
      }
      acceptedAny = true;
      windStationHw[id] = inObsMs;
      nextStations[id] = Object.assign({}, inSt, { __fromCache: inCached, __degraded: false, __rejectedFuture: false });
    });
    if (isFinite(inBuilt) && (!regressedAny || acceptedAny || Object.keys(incoming.stations).length === 0)) {
      if (inBuilt > windBuiltHw) windBuiltHw = inBuilt;
    }
    return { feed: Object.assign({}, incoming, { stations: nextStations }), acceptedAny: acceptedAny, regressedOnly: regressedAny && !acceptedAny };
  }
  function windNeedsReconnect(obs) {
    if (!obs || obs.__fromCache || windDegraded) return true;
    if (!isPlainWindObj(obs.stations)) return true;
    return Object.keys(obs.stations).some(function (id) {
      var st = obs.stations[id];
      return !!(isPlainWindObj(st) && (st.__fromCache || st.__degraded));
    });
  }
  function addWind(obs) {
    if (!isValidWindFeed(obs)) {
      windDegraded = true;
      refreshWindState();
      return;
    }
    if (obs === groups.wind.obs) return;
    groups.wind.items.forEach(function (it) { it.marker.remove(); });
    groups.wind.items = [];
    markers.wind = [];
    groups.wind.obs = obs;
    var box = document.querySelector('input[data-layer="wind"]');
    if (box && box.checked) setGroup("wind", true);
    refreshWindState();
  }
  var windDegraded = false, windRefreshGen = 0, windOnlineQueued = false, lastOpenWindHtml = "", openWindMeta = null, windBuiltHw = 0, windStationHw = {};
  function refreshWindState() {
    var obs = groups.wind && groups.wind.obs;
    if (!obs) return;
    obs.__degraded = !!windDegraded;
    var openItem = null;
    (groups.wind.items || []).forEach(function (it) {
      if (it && typeof it.refresh === "function") it.refresh(obs);
      if (typeof openWind !== "undefined" && openWind && it && it.id === openWind) openItem = it;
    });
    var nextHtml = openItem ? openItem.html : "";
    if (!openItem && typeof openWind !== "undefined" && openWind && openWindMeta && openWindMeta.id === openWind) {
      var stNow = isPlainWindObj(obs.stations) && Object.prototype.hasOwnProperty.call(obs.stations, openWind) ? obs.stations[openWind] : null;
      var mountable = isPlainWindObj(stNow) && typeof stNow.lat === "number" && Number.isFinite(stNow.lat) && typeof stNow.lon === "number" && Number.isFinite(stNow.lon);
      var vn = (isPlainWindObj(stNow) && stNow.name) || openWindMeta.name || openWind;
      var validNow = mountable && !stNow.__rejectedFuture && stNow.status === "ok" && typeof stNow.wind_kt === "number" && Number.isFinite(stNow.wind_kt) && stNow.wind_kt >= 0;
      if (!validNow) {
        nextHtml = hero(openWindMeta.lat, openWindMeta.lon, "wind", "NO DATA", vn) +
          '<div class="body"><div class="big">Wind reading unavailable</div>' +
          '<p class="wx-stale-banner" role="status">No live reading · ' + esc(vn) + " (" + esc(openWind) + ")</p>" +
          safetyHTML([{ href: "https://www.ndbc.noaa.gov/station_page.php?station=" + openWind.toLowerCase(), label: "NOAA NDBC · " + vn + " (" + openWind + ")" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
      } else if (typeof window !== "undefined" && window.SalishWeather && window.SalishWeather.windMarkerState) {
        var g = window.SalishWeather.windMarkerState(obs, stNow, Date.now(), { degraded: !!(stNow.__degraded || obs.__degraded), fromCache: !!(stNow.__fromCache || obs.__fromCache) });
        if (!g.live) {
          nextHtml = hero(openWindMeta.lat, openWindMeta.lon, "wind", g.badge || "STALE", vn) +
            '<div class="body"><div class="big">' + (g.stale ? "Stale wind reading" : "Wind reading unavailable") + '</div>' +
            '<p class="wx-stale-banner" role="status">' + esc(g.statusText || "No live reading") + " · " + esc(vn) + " (" + esc(openWind) + ")</p>" +
            safetyHTML([{ href: "https://www.ndbc.noaa.gov/station_page.php?station=" + openWind.toLowerCase(), label: "NOAA NDBC · " + vn + " (" + openWind + ")" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
        }
      }
    }
    if (nextHtml && typeof card !== "undefined" && card && typeof openWind !== "undefined" && openWind &&
        (typeof isCardOpenOrOpening === "function" ? isCardOpenOrOpening() : !card.hidden) && typeof mountCardChrome === "function") {
      if (nextHtml !== lastOpenWindHtml) {
        var sc = card.querySelector ? card.querySelector(".card-scroll") : null;
        var top = sc ? sc.scrollTop : card.scrollTop;
        mountCardChrome(nextHtml);
        lastOpenWindHtml = nextHtml;
        if (typeof window !== "undefined" && window.SalishSpecies && window.SalishSpecies.render) window.SalishSpecies.render(card);
        if (typeof cardLngLat !== "undefined" && cardLngLat) {
          try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: cardLngLat.lat, lon: cardLngLat.lng, el: card, openSeq: typeof cardAnimToken !== "undefined" ? cardAnimToken : null, ref: typeof activeCardRef !== "undefined" ? activeCardRef : null, placeCtx: typeof activePlaceCtx !== "undefined" ? activePlaceCtx : null, isMarine: true } })); } catch (e) { /* old browser */ }
        }
        var sc2 = card.querySelector ? card.querySelector(".card-scroll") : null;
        if (sc2) sc2.scrollTop = top;
      }
    }
  }
  // A wind marker is fresh inside its feed's own window: live_obs.json `stale_after_h` (fetch_live_obs.py), read here exactly as
  // the weather strip reads it (SalishWeather.windStaleMs), so one reading is never fresh on the map and stale in the strip. A
  // feed that states no window is not trusted, and neither is a reading dated after the feed was built. Speeds are whole knots,
  // as on the strip and on Home.
  function mountWind(obs) {
    if (!obs || typeof obs !== "object" || Array.isArray(obs) || !obs.stations || typeof obs.stations !== "object" || Array.isArray(obs.stations)) return;
    var futureSkewMs = 5 * 60000;
    Object.keys(obs.stations).forEach(function (id) {
      var s = obs.stations[id];
      if (!s || typeof s !== "object" || Array.isArray(s) || typeof s.lat !== "number" || !Number.isFinite(s.lat) || typeof s.lon !== "number" || !Number.isFinite(s.lon)) return;
      var el = document.createElement("button");
      el.type = "button";
      el.className = "mk wind";
      var item = { id: id, ll: [s.lon, s.lat], el: el, marker: null, name: s.name, html: "" };
      function refresh(curObs) {
        var feed = curObs || obs;
        var hasSt = !!(feed && feed.stations && typeof feed.stations === "object" && !Array.isArray(feed.stations) && Object.prototype.hasOwnProperty.call(feed.stations, id) && feed.stations[id] && typeof feed.stations[id] === "object" && !Array.isArray(feed.stations[id]));
        var st = hasSt ? feed.stations[id] : { name: s.name, lat: s.lat, lon: s.lon, status: "unavailable" };
        var nowMs = Date.now();
        var winMs = typeof obs.stale_after_h === "number" && isFinite(obs.stale_after_h) && obs.stale_after_h > 0 ? obs.stale_after_h * HOUR : 0;
        if (feed !== obs) winMs = typeof feed.stale_after_h === "number" && isFinite(feed.stale_after_h) && feed.stale_after_h > 0 ? feed.stale_after_h * HOUR : 0;
        var tsParse = typeof window !== "undefined" && window.SalishTime && typeof window.SalishTime.parse === "function" ? window.SalishTime.parse : (typeof parseTs === "function" ? parseTs : Date.parse);
        var builtMs = tsParse(feed.generated_utc || "");
        var obsMs = st.observed_utc ? tsParse(st.observed_utc) : NaN;
        var stale = !isFinite(obsMs) || !(winMs > 0) || Date.now() - obsMs > winMs || (isFinite(builtMs) && obsMs > builtMs);
        var futureObs = !!st.__rejectedFuture || (isFinite(obsMs) && obsMs > nowMs + futureSkewMs);
        if (futureObs) stale = true;
        var statusOk = st.status === "ok";
        var validWind = typeof st.wind_kt === "number" && Number.isFinite(st.wind_kt) && st.wind_kt >= 0;
        var fresh = statusOk && validWind && !stale;
        var isDegraded = !!(st.__degraded || (feed && feed.__degraded));
        var rowCached = !!(st.__fromCache || (feed && feed.__fromCache));
        var onlineNow = typeof navigator === "undefined" || navigator.onLine !== false;
        var gate = typeof window !== "undefined" && window.SalishWeather && window.SalishWeather.windMarkerState
          ? window.SalishWeather.windMarkerState(feed, st, nowMs, { degraded: isDegraded, fromCache: rowCached })
          : { live: fresh && onlineNow && !isDegraded && !rowCached, badge: (!statusOk || !validWind) ? "NO DATA" : stale ? "STALE" : (isDegraded || !onlineNow ? "OFFLINE" : (rowCached ? "CACHED" : "WIND")), statusText: "" };
        var ok = fresh && validWind && gate.live;
        var kt = Math.round(s.wind_kt), gust = s.gust_kt != null ? Math.round(s.gust_kt) : null;
        kt = validWind ? (Math.round(st.wind_kt) === 0 ? 0 : Math.round(st.wind_kt)) : null;
        gust = typeof st.gust_kt === "number" && Number.isFinite(st.gust_kt) && st.gust_kt >= 0 ? (Math.round(st.gust_kt) === 0 ? 0 : Math.round(st.gust_kt)) : null;
        var validDir = typeof st.wind_dir_deg === "number" && Number.isFinite(st.wind_dir_deg) && st.wind_dir_deg >= 0 && st.wind_dir_deg <= 360;
        var dir = validDir ? compass(st.wind_dir_deg === 0 ? 0 : st.wind_dir_deg) : "";
        if (stale || !ok) el.classList.add("none");
        else if (typeof el.classList.remove === "function") el.classList.remove("none");
        el.innerHTML = ok && validDir ? arrow(((st.wind_dir_deg === 0 ? 0 : st.wind_dir_deg) + 180) % 360) : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="#AEB9C5"/></svg>';
        var speedHead = kt + " kt" + (gust != null ? ", gusts " + gust + " kt" : "");
        var headParts = dir ? ["From " + dir, speedHead] : [speedHead];
        var windHead = ok
          ? phraseHeadline(headParts)
          : (fresh ? phraseHeadline(headParts)
            : (!statusOk || !validWind ? "Wind reading unavailable" : (stale && isFinite(obsMs) ? "Stale wind reading" : "Wind reading unavailable")));
        var staleDetail = futureObs && statusOk && validWind
          ? "Unverified observation time — live wind unavailable · " + esc(st.name) + " (" + esc(id) + ")"
          : (stale && statusOk && validWind && isFinite(obsMs) ? "Last observed " + esc(pt(st.observed_utc, true)) + " — live wind unavailable · " + esc(st.name) + " (" + esc(id) + ")" : "No live reading · " + esc(st.name) + " (" + esc(id) + ")");
        var body = ok
          ? '<div class="big">' + windHead + "</div>" +
            '<div class="sub">Observed ' + esc(pt(st.observed_utc, true)) + " · " + esc(st.name) + " (" + esc(id) + ")</div>"
          : '<div class="big">' + windHead + "</div>" +
            '<p class="wx-stale-banner" role="status">' + (fresh && gate.statusText ? esc(gate.statusText) + " · " + esc(st.name) + " (" + esc(id) + ")" : staleDetail) + "</p>";
        item.html = hero(st.lat, st.lon, "wind", gate.badge || (stale ? "STALE" : "WIND"), st.name) + '<div class="body">' + body +
          safetyHTML([{ href: "https://www.ndbc.noaa.gov/station_page.php?station=" + id.toLowerCase(), label: "NOAA NDBC · " + st.name + " (" + id + ")" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
        el.setAttribute("aria-label", st.name + " wind station" + (ok ? (dir ? ", from " + dir : ",") + " " + kt + " kt" + (gust != null ? ", gusts " + gust + " kt" : "") : ", live wind unavailable"));
        el.setAttribute("title", st.name + " wind station" + (ok ? (dir ? ", from " + dir : ",") + " " + kt + " kt" + (gust != null ? ", gusts " + gust + " kt" : "") : ", live wind unavailable"));
      }
      item.refresh = refresh;
      refresh(obs);
      function showWind(preserveCamera) {
        refresh((groups.wind && groups.wind.obs) || obs);
        openCard(item.html, [s.lon, s.lat], { ref: { kind: "wind", id: id }, isMarine: true, preserveCamera: preserveCamera });
        if (typeof openWind !== "undefined") openWind = id;
        if (typeof openWindMeta !== "undefined") openWindMeta = { id: id, name: s.name || id, lat: s.lat, lon: s.lon };
        if (typeof lastOpenWindHtml !== "undefined") lastOpenWindHtml = item.html;
      }
      el.addEventListener("click", function (ev) {
        ev.stopPropagation();
        showWind(false);
      });
      item.marker = new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map);
      // MapLibre supplies its own generic label when the marker mounts.
      el.setAttribute("aria-label", el.getAttribute("title"));
      groups.wind.items.push(item);
      if (typeof pendingCard !== "undefined" && pendingCard && pendingCard.kind === "wind" && pendingCard.id === id) {
        restorePublicCard("wind", function (_, wanted) { if (wanted()) showWind(true); });
      }
    });
  }

  // ---- moon (approximate, from the mean synodic month) ----
  function showMoon() {
    var el = document.getElementById("moonNow");
    if (!el) return;
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = (((NOW() - ref) / 86400000) % syn + syn) % syn;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor((age / syn) * 8 + 0.5) % 8];
    var illum = (1 - Math.cos(2 * Math.PI * age / syn)) / 2 * 100;
    el.textContent = name + " · " + illum.toFixed(1) + "% illuminated";
  }
  showMoon();

  var isDragging = false;
  map.on("dragstart", function () { isDragging = true; });
  map.on("dragend", function () { isDragging = false; invalidateMovedAlerts(); });
  map.on("move", function () { if (!isDragging) invalidateMovedAlerts(); });
  setInterval(function () {
    refreshAlertsRow();
    if (typeof bootRows !== "undefined" && bootRows) refreshBootRows();
    if (typeof refreshWindState === "function") refreshWindState();
  }, 60000);
  window.addEventListener("offline", function () {
    refreshAlertsRow();
    if (typeof windDegraded !== "undefined") windDegraded = true;
    if (typeof windRefreshGen !== "undefined") windRefreshGen++;
    if (typeof windOnlineQueued !== "undefined") windOnlineQueued = false;
    if (typeof refreshWindState === "function") refreshWindState();
  });
  window.addEventListener("pageshow", function () {
    refreshAlertsRow();
    if (typeof refreshWindState === "function") refreshWindState();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      refreshAlertsRow();
      if (typeof refreshWindState === "function") refreshWindState();
    }
  });

  // First paint: tiny boot.json only. No live NWS, no large catalogs.
  var bootRequest = 0, dataRequest = 0, marineAreas = null;
  function loadBoot() {
    var id = ++bootRequest;
    getJSON("./data/boot.json").then(function (boot) {
      if (id !== bootRequest) return;
      if (predData) bootData = boot; // don't repaint an older tide over predictions
      else {
        try { paintBoot(boot); }
        catch (e) {
          if (typeof console !== "undefined" && console && console.warn) console.warn(e);
          markFirstPaint();
        }
      }
    }, function () {
      if (id !== bootRequest) return;
      renderAlertsRow([], { boot:true, failed:true });
      markFirstPaint();
    });
  }
  loadBoot();

  // ---- load data (after first paint so the Right now sheet is not blocked) ----
  function fetchWindNoStore() {
    var myGen = ++windRefreshGen;
    fetch("./data/live_obs.json", { cache: "no-store" })
      .then(function (r) {
        if (!r || !r.ok) throw new Error("HTTP " + (r ? r.status : 0));
        var h = r.headers;
        var fromCache = !!(h && typeof h.get === "function" && (h.get("x-st-from-cache") === "1" || h.get("X-Salish-Cached") === "1" || h.get("x-salish-cached") === "1"));
        return r.json().then(function (obs) {
          if (isPlainWindObj(obs)) obs.__fromCache = fromCache || !!obs.__fromCache;
          return obs;
        });
      })
      .then(function (obs) {
        if (myGen !== windRefreshGen) return;
        if (!isValidWindFeed(obs)) { windDegraded = true; refreshWindState(); return; }
        var prev = groups.wind && groups.wind.obs;
        var rec = reconcileWindFeed(obs, prev, Date.now(), windDegraded);
        if (rec.rejectedFuture) { windDegraded = true; refreshWindState(); return; }
        if (rec.olderFeed) {
          if (obs.__fromCache && prev) {
            prev.__fromCache = true;
            windDegraded = false;
            refreshWindState();
          }
          return;
        }
        windDegraded = rec.regressedOnly ? windDegraded : false;
        rec.feed.__degraded = windDegraded;
        addWind(rec.feed);
      })
      .catch(function () {
        if (myGen !== windRefreshGen) return;
        windDegraded = true;
        refreshWindState();
      });
  }
  function triggerWindReconnect() {
    if (windOnlineQueued) return;
    windOnlineQueued = true;
    Promise.resolve().then(function () { windOnlineQueued = false; });
    fetchWindNoStore();
  }
  function loadMapData(skipWind) {
    var id = ++dataRequest;
    if (!skipWind) {
      var myWindGen = ++windRefreshGen;
      getJSON("./data/live_obs.json").then(function (obs) {
        if (id !== dataRequest || myWindGen !== windRefreshGen) return;
        if (!isValidWindFeed(obs)) {
          windDegraded = true;
          refreshWindState();
          return;
        }
        var prev = groups.wind && groups.wind.obs;
        var rec = reconcileWindFeed(obs, prev, Date.now(), windDegraded);
        if (rec.rejectedFuture) {
          windDegraded = true;
          refreshWindState();
          return;
        }
        if (rec.olderFeed) {
          if (obs.__fromCache && prev) {
            prev.__fromCache = true;
            windDegraded = false;
            refreshWindState();
          }
          return;
        }
        windDegraded = rec.regressedOnly ? windDegraded : false;
        rec.feed.__degraded = windDegraded;
        addWind(rec.feed);
      }).catch(function () {
        if (id !== dataRequest || myWindGen !== windRefreshGen) return;
        windDegraded = true;
        refreshWindState();
      });
    }
    Promise.all([getJSON("./data/predictions.json"),getJSON("./data/marine_areas.geojson").catch(function () {
      return null;
    })]).then(function (data) {
      if (id !== dataRequest) return;
      var pred = data[0];
      if (pred === predData && marineAreas === data[1]) return;
      stationLookup = window.SalishStationAffinity.build(data[1],pred);
      marineAreas = data[1];
      if (pred !== predData) addCurrents(pred);
      paintHome();
      refreshCurrentCard();
      window.SalishPredictionsFailed = false;
      window.SalishPredictions = pred;
      try { window.dispatchEvent(new CustomEvent("salish:predictions", { detail: pred })); } catch (e) { /* old browser */ }
    })
      .catch(function () {
        if (id !== dataRequest || predData) return;
        paintTideAnswer(null, NOW());
        window.SalishPredictionsFailed = true; try { window.dispatchEvent(new Event("salish:predictions-failed")); } catch (e) { /* old browser */ } // for the verdict line (verdict.js)
        refreshBootRows();
      });
  }
  window.addEventListener("online", function () {
    if (dataRequest && windNeedsReconnect(groups.wind.obs)) triggerWindReconnect();
  });
  window.addEventListener("salish:online", function () {
    if (!bootData || bootData.__fromCache) loadBoot();
    var needWind = !!(dataRequest && windNeedsReconnect(groups.wind.obs));
    if (needWind) triggerWindReconnect();
    // Respect the first-paint gate. Reload missing and worker-saved feeds
    // independently, even if the other feeds already have live data.
    if (dataRequest && (!predData || predData.__fromCache || !marineAreas || marineAreas.__fromCache)) loadMapData(true);
  });
  card.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest && e.target.closest("[data-st-nodata] [data-st-retry]");
    if (btn && window.SalishTime && !window.SalishTime.live() && window.SalishTime.set) window.SalishTime.set(null);
  });
  document.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("[data-view-slack]");
    if (button && window.SalishTime && window.SalishTime.set) {
      var ms = Number(button.getAttribute("data-view-slack"));
      if (Number.isFinite(ms)) window.SalishTime.set(new Date(ms));
    }
  });
  window.addEventListener("salish:weather", function (e) {
    if (typeof statewideOverview !== "undefined" && statewideOverview) return;
    var d = (e && e.detail) || (window.SalishWeather && window.SalishWeather.day ? window.SalishWeather.day() : null);
    if (d) {
      var stalePoint = false;
      if (Number.isFinite(d.alertsLat) && Number.isFinite(d.alertsLon)) {
        var curKey = typeof alertPoint === "function" ? alertPoint() : "";
        if (!curKey) {
          var curPt = (typeof selectedOverviewTarget !== "undefined" && selectedOverviewTarget && Number.isFinite(selectedOverviewTarget.lat) && Number.isFinite(selectedOverviewTarget.lon))
            ? { lat: selectedOverviewTarget.lat, lon: selectedOverviewTarget.lon }
            : (typeof map !== "undefined" && map && typeof map.getCenter === "function"
              ? { lat: map.getCenter().lat, lon: map.getCenter().lng }
              : (typeof waterPoint === "function" ? waterPoint() : null));
          if (curPt && Number.isFinite(curPt.lat) && Number.isFinite(curPt.lon)) {
            curKey = (+curPt.lat).toFixed(4) + "," + (+curPt.lon).toFixed(4);
          }
        }
        var incomingKey = (+d.alertsLat).toFixed(4) + "," + (+d.alertsLon).toFixed(4);
        if (curKey && incomingKey !== curKey) stalePoint = true;
      }
      if (!stalePoint) {
        renderAlertsRow(d.alerts || [], { failed: !!d.alertsFailed, current: !!d.alertsCurrent, degraded: !!d.degraded, asOf: d.asOf || "", checkedAt: d.alertsCheckedAt, scope: d.alertsScope || "", zone: d.alertsZone || "", office: d.alertsOffice || "", lat: d.alertsLat, lon: d.alertsLon, verifyUrl: d.alertsVerifyUrl || "", verifyLabel: d.alertsVerifyLabel || "", marineVerifyUrl: d.alertsMarineVerifyUrl || "" });
      }
    }
    if (typeof predData === "undefined" || !predData) return;
    var tide = typeof stationPair === "function" && typeof waterPoint === "function" ? stationPair(waterPoint()).tide : null;
    if (typeof paintTideAnswer === "function") paintTideAnswer(tide && tide.st, NOW());
  });
  window.addEventListener("salish:engine", function () {
    var start = function () { loadMapData(); };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
    else start();
  });

  // ---- Plan W: Explicit Statewide WA Overview — Two-Step 5 Regions, Collision-Safe 44px Controls & Basin-Validated Exit ----
  var FALLBACK_WA_REGIONS = [
    { id: "coast-range", name: "Coast Range", anchor: [-124.15, 47.45], fit_bounds: [[-124.85, 46.20], [-123.15, 48.45]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
    { id: "puget-basin", name: "Puget Basin", anchor: [-122.45, 48.05], fit_bounds: [[-123.55, 46.95], [-121.75, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
    { id: "cascade-range", name: "Cascade Range", anchor: [-121.15, 46.85], fit_bounds: [[-122.25, 45.54], [-120.05, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
    { id: "columbia-plateau", name: "Columbia Plateau", anchor: [-118.95, 46.75], fit_bounds: [[-120.55, 45.54], [-116.91, 47.85]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
    { id: "okanogan-highlands", name: "Okanogan Highlands", anchor: [-118.55, 48.45], fit_bounds: [[-120.45, 47.50], [-116.91, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." }
  ];
  var FALLBACK_REGION_ORDER = ["puget-basin", "okanogan-highlands", "coast-range", "cascade-range", "columbia-plateau"];
  var overviewLevel = statewideOverview ? "statewide" : null;
  var activeRegionId = null, lastPickedRegionId = null, activeRegionFitZoom = 0;
  var overviewBar = null, overviewRegions = [], overviewVisibleRegions = [], overviewFallbackEl = null;
  var overviewPins = [], overviewVisiblePins = [], overviewUserInteracted = false;
  var selectedOverviewTarget = null, overviewSelectionToken = 0, regionTransitionToken = 0, overviewEaseInFlight = false;
  var overviewMutedLayers = Object.create(null);
  var OVERVIEW_QUIET_LAYER_RE = /^(?:pl-(?:launch|pier|beach)-|st-(?:cluster|count|glow|dot|hit|lab)$|hs-(?:area|cl|cn|sub-pt|pt|dot|hit|sub-hit)$)/;
  var OVERVIEW_ZOOM_EXIT_MIN = 8.2;

  function getRegionsList() {
    var SW = window.SalishStatewide;
    if (SW && Array.isArray(SW.REGIONS) && SW.REGIONS.length === 5) return SW.REGIONS;
    return FALLBACK_WA_REGIONS;
  }

  function findRegionById(id) {
    if (!id) return null;
    var SW = window.SalishStatewide;
    if (SW && typeof SW.getRegionById === "function") {
      var r = SW.getRegionById(id);
      if (r) return r;
    }
    var list = getRegionsList();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function getPlacesForActiveRegion(regionId, nowMs) {
    var SW = window.SalishStatewide;
    if (!SW || !regionId) return [];
    if (typeof SW.getPlacesByRegion === "function") {
      return SW.getPlacesByRegion(regionId, { nowMs: nowMs }) || [];
    }
    var all = typeof SW.selectPlaces === "function" ? (SW.selectPlaces({ nowMs: nowMs, viewportWidth: 1440, minSepDeg: 0 }) || []) : [];
    var byBrowse = all.filter(function (p) { return p && p.browse_region === regionId; });
    if (byBrowse.length) return byBrowse;
    var rg = findRegionById(regionId);
    if (rg && Array.isArray(rg.fit_bounds) && rg.fit_bounds.length === 2) {
      var b = rg.fit_bounds;
      return all.filter(function (p) {
        return p && Number.isFinite(p.lon) && Number.isFinite(p.lat) &&
          p.lon >= b[0][0] && p.lon <= b[1][0] && p.lat >= b[0][1] && p.lat <= b[1][1];
      });
    }
    return [];
  }

  function hideOverviewBar() {
    var bar = overviewBar || (document.getElementById && document.getElementById("stOverviewBar"));
    if (bar) {
      bar.hidden = true;
      if (bar.style) bar.style.display = "none";
    }
  }

  function syncOverviewLayerQuiet() {
    if (!map || typeof map.setLayoutProperty !== "function") return;
    if (statewideOverview) {
      var style = typeof map.getStyle === "function" ? map.getStyle() : null;
      var layers = (style && Array.isArray(style.layers)) ? style.layers : [];
      for (var i = 0; i < layers.length; i++) {
        var lid = layers[i] && layers[i].id;
        if (!lid || !OVERVIEW_QUIET_LAYER_RE.test(lid)) continue;
        var vis = typeof map.getLayoutProperty === "function" ? map.getLayoutProperty(lid, "visibility") : (layers[i].layout && layers[i].layout.visibility);
        if (vis !== "none") {
          if (!Object.prototype.hasOwnProperty.call(overviewMutedLayers, lid)) overviewMutedLayers[lid] = vis || "visible";
          try { map.setLayoutProperty(lid, "visibility", "none"); } catch (e) {}
        }
      }
      // Level 1 statewide overview hides water_name so wheel/pinch zoom never reveals local water labels before a region/place is chosen.
      var hasWaterName = (typeof map.getLayer === "function" && !!map.getLayer("water_name")) ||
        layers.some(function (l) { return l && l.id === "water_name"; });
      if (hasWaterName) {
        if (overviewLevel === "statewide") {
          var wnVis = typeof map.getLayoutProperty === "function" ? map.getLayoutProperty("water_name", "visibility") : "visible";
          if (wnVis !== "none") {
            if (!Object.prototype.hasOwnProperty.call(overviewMutedLayers, "water_name")) overviewMutedLayers["water_name"] = wnVis || "visible";
            try { map.setLayoutProperty("water_name", "visibility", "none"); } catch (e) {}
          }
        } else if (Object.prototype.hasOwnProperty.call(overviewMutedLayers, "water_name")) {
          var wnOrig = overviewMutedLayers["water_name"];
          delete overviewMutedLayers["water_name"];
          try { map.setLayoutProperty("water_name", "visibility", wnOrig || "visible"); } catch (e) {}
        }
      }
      return;
    }
    var mutedIds = Object.keys(overviewMutedLayers);
    for (var j = 0; j < mutedIds.length; j++) {
      var id = mutedIds[j];
      var orig = overviewMutedLayers[id];
      delete overviewMutedLayers[id];
      if (typeof map.getLayer === "function" && !map.getLayer(id)) continue;
      var desired = orig;
      var lp = document.getElementById("layers");
      if (lp && typeof lp.querySelector === "function") {
        var cb = id.indexOf("pl-launch-") === 0 ? lp.querySelector('input[data-place="launch"]')
          : id.indexOf("pl-pier-") === 0 ? lp.querySelector('input[data-place="pier"]')
          : id.indexOf("pl-beach-") === 0 ? lp.querySelector('input[data-place="beach"]')
          : id.indexOf("st-") === 0 ? document.getElementById("stLayer")
          : id.indexOf("hs-") === 0 ? document.getElementById("hsLayer") : null;
        if (cb && typeof cb.checked === "boolean" && !cb.disabled) desired = cb.checked ? "visible" : "none";
      }
      try { map.setLayoutProperty(id, "visibility", desired); } catch (e) {}
    }
  }

  function isMarinePlace(p) {
    if (!p || typeof p !== "object") return false;
    if (typeof p.is_marine === "boolean") return p.is_marine;
    var act = p.open_action && p.open_action.type;
    var acc = String(p.access_type || "").toLowerCase();
    if (act === "hotspot") return true;
    if (act === "place" && /(pier|beach|marine)/.test(acc)) return true;
    return false;
  }

  function ensureOverviewBar() {
    if (!overviewBar) overviewBar = document.getElementById("stOverviewBar");
    if (!overviewBar && document.body && document.createElement) {
      overviewBar = document.createElement("div");
      overviewBar.id = "stOverviewBar";
      overviewBar.className = "wxstrip st-ov-bar";
      overviewBar.setAttribute("role", "region");
      overviewBar.setAttribute("aria-label", "Washington fishing map overview");
      overviewBar.innerHTML =
        '<button type="button" id="stAllRegionsBtn" class="st-ov-back" hidden>All regions</button>' +
        '<span class="st-ov-msg">Pick a region</span>' +
        '<span class="wx-sep" aria-hidden="true"></span>' +
        '<span class="st-ov-links">' +
          '<a href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">NWS ↗</a>' +
          ' · <a href="https://fortress.wa.gov/doh/biotoxin/biotoxin.html" target="_blank" rel="noopener noreferrer">WA DOH ↗</a>' +
          ' · <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW ↗</a>' +
        '</span>';
      var bar = document.querySelector(".bar") || document.querySelector(".stnav");
      if (bar && bar.parentNode) bar.parentNode.insertBefore(overviewBar, bar.nextSibling);
      else document.body.appendChild(overviewBar);
    }
    if (overviewBar && !overviewBar._stOvWired && overviewBar.addEventListener) {
      overviewBar._stOvWired = true;
      overviewBar.addEventListener("click", function (ev) {
        var t = ev && ev.target;
        var btn = t && (t.id === "stAllRegionsBtn" ? t : (t.closest && t.closest("#stAllRegionsBtn")));
        if (btn) {
          if (ev.stopPropagation) ev.stopPropagation();
          showAllRegions();
        }
      });
    }
    return overviewBar;
  }

  function renderOverviewPrompt() {
    if (document.body && document.body.classList) {
      document.body.classList.toggle("statewide-overview", !!statewideOverview);
      if (document.body.setAttribute) {
        document.body.setAttribute("data-overview", statewideOverview ? (overviewLevel || "statewide") : "local");
        document.body.setAttribute("data-overview-region", statewideOverview && activeRegionId ? activeRegionId : "");
      }
    }
    if (!statewideOverview) {
      hideOverviewBar();
      var vWhenExit = document.getElementById("verdictWhen"), vBoxExit = document.getElementById("verdict");
      if (vWhenExit && /pick a (?:region|place or zoom in)/i.test(vWhenExit.textContent || "")) {
        vWhenExit._v = "";
        vWhenExit.textContent = "";
      }
      if (vBoxExit && /pick a (?:region|place or zoom in)/i.test(vBoxExit.getAttribute("aria-label") || "")) {
        vBoxExit.setAttribute("aria-label", "");
      }
      return;
    }
    var bar = ensureOverviewBar();
    var rg = overviewLevel === "region" ? findRegionById(activeRegionId) : null;
    var promptTxt = rg ? "Pick a place or zoom in" : "Pick a region";
    if (bar) {
      bar.hidden = false;
      if (bar.style) bar.style.display = "";
      var backBtn = (bar.querySelector && bar.querySelector("#stAllRegionsBtn")) || document.getElementById("stAllRegionsBtn");
      if (backBtn) backBtn.hidden = !(overviewLevel === "region");
      var msgEl = bar.querySelector && bar.querySelector(".st-ov-msg");
      if (msgEl) msgEl.textContent = rg ? (rg.name + " · Pick a place or zoom in") : "Pick a region";
    }
    var wxStrip = document.getElementById("wxStrip");
    if (wxStrip) wxStrip.hidden = true;
    var wxPanel = document.getElementById("wxPanel");
    if (wxPanel) wxPanel.hidden = true;
    var homeEl = document.getElementById("homeWater");
    if (homeEl) homeEl.textContent = rg ? rg.name : "Washington overview";
    var tideAns = document.getElementById("tideAnswer");
    if (tideAns) { tideAns.hidden = true; tideAns.textContent = ""; }
    var tideLab = document.getElementById("tideLab");
    if (tideLab) tideLab.textContent = "Tide";
    var tideEl = document.getElementById("tideNow");
    if (tideEl) tideEl.textContent = promptTxt;
    var slackEl = document.getElementById("slackNow");
    if (slackEl) slackEl.textContent = promptTxt;
    var chartEl = document.getElementById("tideChart");
    if (chartEl) chartEl.innerHTML = "";
    var alertRow = document.getElementById("alertRow"), alertEl = document.getElementById("alertNow");
    if (alertRow) alertRow.hidden = true;
    if (alertEl) alertEl.textContent = "";
    var asOfRow = document.getElementById("bootAsOfRow");
    if (asOfRow) asOfRow.hidden = true;
    var vWhen = document.getElementById("verdictWhen"), vBox = document.getElementById("verdict");
    if (vWhen) { vWhen._v = promptTxt; vWhen.textContent = promptTxt; }
    ["verdictStation", "verdictDir", "verdictWind", "verdictAge"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) { el._v = ""; el.textContent = ""; el.hidden = true; }
    });
    if (vBox) vBox.setAttribute("aria-label", rg ? (rg.name + ": pick a place or zoom in") : "Washington overview: pick a region");
  }

  function clearStatewideRegions() {
    overviewRegions.forEach(function (entry) {
      try { if (entry.marker && entry.marker.remove) entry.marker.remove(); } catch (e) {}
    });
    overviewRegions = [];
    overviewVisibleRegions = [];
    if (overviewFallbackEl) {
      try { if (overviewFallbackEl.remove) overviewFallbackEl.remove(); } catch (e) {}
      overviewFallbackEl = null;
    }
  }

  function clearStatewidePins() {
    overviewPins.forEach(function (entry) {
      try { if (entry.marker && entry.marker.remove) entry.marker.remove(); } catch (e) {}
    });
    overviewPins = [];
    overviewVisiblePins = [];
  }

  function rectsIntersect(a, b, gap) {
    var g = gap || 0;
    return a.l - g < b.r && a.r + g > b.l && a.t - g < b.b && a.b + g > b.t;
  }

  function collectHudRects(W, H) {
    var out = [];
    var sels = [".stnav", "#stOverviewBar", "#wxStrip", "#stModes", "#phoneDock", ".zdock", "#sheet", "#card", "#layers", ".maplibregl-ctrl-bottom-right", ".maplibregl-ctrl-bottom-left", ".maplibregl-ctrl-top-right", ".maplibregl-ctrl-top-left", ".maplibregl-ctrl-attrib", "#mapStatus"];
    sels.forEach(function (sel) {
      var el = document.querySelector && document.querySelector(sel);
      if (!el || el.hidden || typeof el.getBoundingClientRect !== "function") return;
      var r = el.getBoundingClientRect();
      if (!r || !(r.width > 0 && r.height > 0)) return;
      if (r.width >= W * 0.98 && r.height >= H * 0.9) return;
      var padPx = sel.indexOf(".maplibregl-ctrl-") === 0 ? 4 : 0;
      out.push({ l: r.left - padPx, r: r.right + padPx, t: r.top - padPx, b: r.bottom + padPx });
    });
    return out;
  }

  function statewideProvenanceHTML(p) {
    var rawAccess = p.access_type || "Public access";
    var verified = p.verified_date || "Date unavailable";
    var agency = p.source_agency || "WDFW";
    var srcHref = /^https:\/\//i.test(p.source_url || "") ? p.source_url : "https://wdfw.wa.gov/fishing/regulations";
    var isGeoRef = String(rawAccess).toLowerCase() === "geographic-reference" ||
      /gnis/i.test(String(agency)) ||
      (!p.access_note && p.open_action && p.open_action.type === "water");
    var note = p.access_note ? String(p.access_note).trim() : "";
    if (isGeoRef && !/geographic reference/i.test(note)) {
      note = (note ? note + " " : "") + "Geographic reference — verify public shore/launch access locally.";
    }
    return '<div class="rb-slot" data-wa-provenance="1" data-access-type="' + esc(rawAccess) + '">' +
      '<div class="ov-rows">' +
        '<div class="ov-row"><span>Access</span><b>' + esc(rawAccess) + '</b></div>' +
        '<div class="ov-row"><span>Checked</span><b>' + esc(verified) + '</b></div>' +
        '<div class="ov-row"><span>Source</span><a href="' + esc(srcHref) + '" target="_blank" rel="noopener noreferrer">' + esc(agency) + ' ↗</a></div>' +
      '</div>' +
      (note ? '<p class="ov-warn" data-wa-access-note="1"><b>Access note:</b> ' + esc(note) + '</p>' : '') +
      '</div>';
  }

  function ensureCardProvenance(p) {
    if (!card || card.hidden || !p) return;
    if (card.querySelector && card.querySelector("[data-wa-provenance]")) return;
    var host = (card.querySelector && (card.querySelector(".rb-body") || card.querySelector(".body") || card.querySelector(".card-scroll"))) || card;
    if (host && host.insertAdjacentHTML) {
      host.insertAdjacentHTML("beforeend", statewideProvenanceHTML(p));
    }
  }

  function statewidePlaceCardHTML(p) {
    var region = String(p.region || "wa").toUpperCase();
    var basin = p.basin ? String(p.basin).replace(/[_-]+/g, " ") : "Washington";
    var summary = p.summary || "Check official WDFW regulations and local conditions before fishing.";
    var record = p.open_action && p.open_action.type === "recon_spot" && /^([a-z0-9-]+):/.exec(p.open_action.id);
    var access = record ? '<div class="rb-slot"><h4 class="rb-tag">Access record</h4><p>' +
      esc(p.source_id || p.name) + ' · ' + esc(p.access_note || p.access_type || "Verify access") +
      '</p><a class="rb-link" href="./lakes/' + record[1] + '/">Lake profile, access sites and sources →</a></div>' : "";
    var isMarine = isMarinePlace(p);
    var srcHref = /^https:\/\//i.test(p.source_url || "") ? p.source_url : "https://wdfw.wa.gov/fishing/regulations";
    var agency = p.source_agency || "WDFW";
    return '<div class="rb-card" data-wa-place-card="' + esc(p.id) + '" data-region="' + esc(p.region || "") + '"><div class="rb-body">' +
      '<div class="rb-tier1"><span class="rb-kind">' + esc(region + " WA · " + basin) + '</span>' +
      '<h3 class="ov-title">' + esc(p.name) + '</h3></div>' +
      statewideProvenanceHTML(p) + access +
      (record && window.SalishLakeTrips ? window.SalishLakeTrips.camping(record[1]) : "") +
      '<div class="rb-slot"><p class="hs-sum">' + esc(summary) + '</p></div>' +
      '<div class="rb-slot"><h4 class="rb-tag">Check before you go</h4>' +
      '<div data-rb-emergency-host></div>' +
      '<div class="rb-banner"><b>Verify current rules &amp; conditions</b>Seasons, limits and closures change mid-season.</div>' +
      '<div class="rb-links">' +
        '<a class="rb-link" href="' + esc(srcHref) + '" target="_blank" rel="noopener noreferrer">' + esc(agency) + ' source ↗</a>' +
        '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW regulations ↗</a>' +
        '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">WDFW emergency rules ↗</a>' +
        '<a class="rb-link" href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">NWS weather ↗</a>' +
        (isMarine ? '<a class="rb-link" href="https://fortress.wa.gov/doh/biotoxin/biotoxin.html" target="_blank" rel="noopener noreferrer">WA DOH shellfish ↗</a>' : '') +
      '</div></div>' +
      '<p class="rb-safe">Planning only — not for navigation. Sourced access &amp; water facts only; no fishing openings inferred.</p>' +
      '<span class="sp" hidden></span></div></div>';
  }

  function readOverviewHistoryState() {
    try {
      var h = typeof history !== "undefined" ? history : (window && window.history);
      var s = h && h.state;
      return s && typeof s === "object" ? Object.assign({}, s) : {};
    } catch (e) { return {}; }
  }

  function validOverviewRegionId(v) {
    if (typeof v !== "string" || !v) return null;
    var rg = findRegionById(v);
    return rg ? rg.id : null;
  }

  function writeOverviewHistory(method, nextRegionId, extra) {
    try {
      var h = typeof history !== "undefined" ? history : (window && window.history);
      if (!h) return false;
      var fn = method === "push" ? h.pushState : h.replaceState;
      if (typeof fn !== "function") return false;
      var next = readOverviewHistoryState();
      if (nextRegionId) next.stOverviewRegion = nextRegionId;
      else delete next.stOverviewRegion;
      if (extra && typeof extra === "object") {
        Object.keys(extra).forEach(function (k) {
          if (extra[k] === undefined) delete next[k];
          else next[k] = extra[k];
        });
      }
      var loc = typeof location !== "undefined" ? location : (window && window.location);
      var rawHash = (loc && typeof loc.hash === "string" && !/^#wp=/i.test(loc.hash)) ? loc.hash : "";
      var sameUrl = (loc && typeof loc.pathname === "string")
        ? (loc.pathname + (loc.search || "") + rawHash)
        : "";
      if (sameUrl) fn.call(h, next, "", sameUrl);
      else fn.call(h, next, "");
      return true;
    } catch (e) { return false; }
  }

  function closeCardImmediatelyForOverview() {
    if (typeof layersReturnAfterCard !== "undefined") layersReturnAfterCard = false;
    if (card && !card.hidden) {
      if (typeof closeCard === "function") closeCard();
      card.hidden = true;
      if (card.classList) card.classList.remove("open");
    }
    if (typeof setCardLifecycle === "function") setCardLifecycle("closed", typeof cardAnimToken !== "undefined" ? cardAnimToken : null);
    else if (card && typeof card.setAttribute === "function") card.setAttribute("data-card-state", "closed");
    if (document.body && document.body.classList) document.body.classList.remove("card-open");
  }

  function openStatewidePlace(p, opts) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false;
    var myToken = ++overviewSelectionToken;
    var marine = isMarinePlace(p);
    var fromRegionId = (statewideOverview && overviewLevel === "region") ? activeRegionId : null;
    overviewUserInteracted = true;
    if (fromRegionId && (!opts || opts.history !== "none")) {
      writeOverviewHistory("push", null, { stOverviewPlace: p.id });
    }
    // Pin explicit destination coordinates and exit overview BEFORE easeTo/jumpTo
    // so (a) neither paintHome() nor weather.js ever reads blind WA/Puget center, and
    // (b) prefers-reduced-motion synchronous easeTo (duration:0 -> zoomend/moveend) never triggers checkBasinValidatedZoomExit().
    selectedOverviewTarget = {
      lat: p.lat, lon: p.lon, region: p.region || "", basin: p.basin || "",
      is_marine: marine, name: p.name || "", id: p.id || "", token: myToken
    };
    exitStatewideOverview("place", selectedOverviewTarget);
    var targetZoom = 11.5;
    var targetPad = typeof cardMapPadding === "function" ? cardMapPadding(true) : { top: 0, right: 0, bottom: 0, left: 0 };
    overviewEaseInFlight = true;
    if (map && typeof map.easeTo === "function") {
      map.easeTo({ center: [p.lon, p.lat], zoom: targetZoom, padding: targetPad, duration: animMs(450) });
    } else if (map && typeof map.jumpTo === "function") {
      map.jumpTo({ center: [p.lon, p.lat], zoom: targetZoom, padding: targetPad });
      overviewEaseInFlight = false;
    } else {
      overviewEaseInFlight = false;
    }
    var fallbackOpen = function () {
      if (myToken !== overviewSelectionToken) return;
      openCard(statewidePlaceCardHTML(p), [p.lon, p.lat], { preserveCamera: true, skipMapPadding: true, isMarine: marine });
      var fallbackOpenSeq = typeof cardAnimToken !== "undefined" ? cardAnimToken : null;
      if (window.SalishEmergency && window.SalishEmergency.hydrateReconCard) {
        var rec = p.open_action && p.open_action.type === "recon_spot" && /^([a-z0-9-]+):/.exec(p.open_action.id);
        var eSpec = { kind: marine ? "place" : "lake", id: rec ? "water:" + rec[1] : p.id, marineArea: p.marine_area || "", name: p.name };
        window.SalishEmergency.hydrateReconCard(card, eSpec, function () {
          var seqOk = fallbackOpenSeq == null || typeof cardAnimToken === "undefined" || cardAnimToken === fallbackOpenSeq;
          var openOk = typeof isCardOpenOrOpening === "function" ? isCardOpenOrOpening() : !!(card && !card.hidden);
          return seqOk && openOk && !!card.querySelector('[data-wa-place-card="' + String(p.id) + '"]');
        });
      }
    };
    var act = p.open_action;
    if (act && act.type === "hotspot" && act.id && window.SalishHotspots && typeof window.SalishHotspots.open === "function") {
      try {
        Promise.resolve(window.SalishHotspots.open(act.id)).then(function (ok) {
          if (myToken !== overviewSelectionToken) return;
          if (ok !== true && (!card || card.hidden)) fallbackOpen();
          else ensureCardProvenance(p);
        }, function () {
          if (myToken === overviewSelectionToken) fallbackOpen();
        });
      } catch (e) { fallbackOpen(); }
    } else if (act && act.type === "place" && act.id && window.SalishPlaces && typeof window.SalishPlaces.openById === "function") {
      if (window.SalishFetch && typeof window.SalishFetch.needDetails === "function") window.SalishFetch.needDetails();
      try {
        var pRes = window.SalishPlaces.openById(act.id);
        Promise.resolve(pRes).then(function (found) {
          if (myToken !== overviewSelectionToken) return;
          if (found && card && !card.hidden) ensureCardProvenance(p);
          else fallbackOpen();
        }, function () {
          if (myToken === overviewSelectionToken) fallbackOpen();
        });
      } catch (e) { fallbackOpen(); }
    } else if (act && act.type === "water" && act.id && window.SalishWaters && typeof window.SalishWaters.openCard === "function") {
      if (window.SalishFetch && typeof window.SalishFetch.needDetails === "function") window.SalishFetch.needDetails();
      try {
        var readyP = window.SalishWaters.ready ? Promise.resolve(window.SalishWaters.ready) : Promise.resolve(true);
        readyP.then(function () {
          if (myToken !== overviewSelectionToken) return;
          var hasWater = typeof window.SalishWaters.byId === "function" ? !!window.SalishWaters.byId(act.id) : true;
          if (hasWater) {
            window.SalishWaters.openCard(act.id);
            if (card && !card.hidden) ensureCardProvenance(p);
            else fallbackOpen();
          } else {
            fallbackOpen();
          }
        }, function () {
          if (myToken === overviewSelectionToken) fallbackOpen();
        });
      } catch (e) { fallbackOpen(); }
    } else {
      fallbackOpen();
    }
    return true;
  }

  function pinLabelFor(p, narrow) {
    var raw = String(p.name || "").trim();
    if (!narrow || overviewLevel === "region") return raw;
    var s = raw.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    if (s.length > 11) {
      s = s.replace(/\s+(Launch|Shore|Pier|River|Beach|Park)$/i, "").trim();
    }
    if (s.length > 11) {
      s = s.replace(/\bLake\b/i, "Lk").trim();
    }
    return s.length > 11 ? s.slice(0, 10).trim() + "…" : s;
  }

  function makeRegionButton(rg) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = "st-wa-region-btn";
    el.setAttribute("data-region-id", String(rg.id));
    el.setAttribute("data-wa-region", String(rg.id));
    el.title = String(rg.name);
    el.innerHTML = '<span class="st-wa-region-lbl">' + esc(rg.name) + '</span>';
    el.addEventListener("click", function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      pickRegion(rg.id);
    });
    return el;
  }

  function mountRegionsFallback(regions, W, H, hud) {
    clearStatewideRegions();
    if (!document.body || !document.createElement) return [];
    var wrap = document.createElement("div");
    wrap.id = "stRegionsFallback";
    wrap.className = "st-wa-regions-fallback";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Choose a Washington region");
    var topBound = 148;
    for (var i = 0; i < hud.length; i++) {
      if (hud[i].t < H * 0.45 && hud[i].b > topBound) topBound = hud[i].b;
    }
    var topPx = Math.min(Math.max(96, Math.round(topBound + 8)), Math.max(96, H - 220));
    var leftSafe = 8, rightSafe = 8;
    for (var j = 0; j < hud.length; j++) {
      var hr = hud[j];
      if (hr.b <= topPx || hr.t >= topPx + 180) continue;
      if (hr.l > W * 0.55) rightSafe = Math.max(rightSafe, Math.round(W - hr.l + 8));
      else if (hr.r < W * 0.45) leftSafe = Math.max(leftSafe, Math.round(hr.r + 8));
    }
    if (W - leftSafe - rightSafe < 220) { leftSafe = 8; rightSafe = 8; }
    if (wrap.style) {
      wrap.style.top = topPx + "px";
      wrap.style.left = leftSafe + "px";
      wrap.style.right = rightSafe + "px";
    }
    var byId = Object.create(null);
    regions.forEach(function (rg) { if (rg && rg.id) byId[rg.id] = rg; });
    var ordered = [];
    FALLBACK_REGION_ORDER.forEach(function (id) { if (byId[id]) { ordered.push(byId[id]); delete byId[id]; } });
    Object.keys(byId).forEach(function (id) { ordered.push(byId[id]); });

    var btnPairs = [];
    ordered.forEach(function (rg) {
      var el = makeRegionButton(rg);
      el.setAttribute("aria-label", rg.name + " region. Show places in " + rg.name);
      wrap.appendChild(el);
      btnPairs.push({ rg: rg, el: el });
    });
    document.body.appendChild(wrap);
    overviewFallbackEl = wrap;
    var curX = leftSafe, curY = topPx;
    btnPairs.forEach(function (item) {
      var rg = item.rg, el = item.el;
      var mr = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      var box;
      if (mr && mr.width > 0 && mr.height > 0) {
        box = { l: mr.left, r: mr.right, t: mr.top, b: mr.bottom };
      } else {
        var estW = Math.max(44, Math.round(22 + String(rg.name).length * 7.2));
        if (curX + estW > W - rightSafe && curX > leftSafe) { curX = leftSafe; curY += 50; }
        box = { l: curX, r: curX + estW, t: curY, b: curY + 44 };
        curX += estW + 6;
      }
      overviewVisibleRegions.push({ id: rg.id, name: rg.name, anchor: rg.anchor, el: el, box: box, mode: "fallback" });
    });
    return overviewVisibleRegions.slice();
  }

  function layoutStatewideRegions() {
    clearStatewidePins();
    clearStatewideRegions();
    if (!statewideOverview || overviewLevel !== "statewide") return [];
    var regions = getRegionsList();
    if (!regions || !regions.length || !map || typeof map.project !== "function") return [];
    var W = Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1280;
    var H = Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 800;
    var pad = overviewPaddingFor(W, H);
    var hud = collectHudRects(W, H);
    var topLim = hud.length ? 4 : Math.max(8, pad.top - 12);
    var botLim = hud.length ? H - 4 : H - Math.max(8, pad.bottom - 12);
    var placed = [];
    var allFitOnMap = (W >= 540 && H >= 580);

    if (allFitOnMap) {
      for (var rIdx = 0; rIdx < regions.length; rIdx++) {
        var rg = regions[rIdx];
        if (!rg || !rg.id || !rg.name || !Array.isArray(rg.anchor) || rg.anchor.length < 2) { allFitOnMap = false; break; }
        var pt = map.project(rg.anchor);
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) { allFitOnMap = false; break; }
        var anchors = pt.x < 100 ? ["left", "center", "bottom", "top"]
          : pt.x > W - 100 ? ["right", "center", "bottom", "top"]
          : ["center", "bottom", "top", "left", "right"];
        var placedOne = false;
        for (var ai = 0; ai < anchors.length; ai++) {
          var anc = anchors[ai];
          var el = makeRegionButton(rg);
          var marker = new maplibregl.Marker({ element: el, anchor: anc }).setLngLat(rg.anchor).addTo(map);
          el.setAttribute("aria-label", rg.name + " region. Show places in " + rg.name);
          var mr = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
          var lblEl = el.querySelector && el.querySelector(".st-wa-region-lbl");
          var lr = lblEl && typeof lblEl.getBoundingClientRect === "function" ? lblEl.getBoundingClientRect() : null;
          var truncated = !!(lblEl && lblEl.clientWidth > 0 && lblEl.scrollWidth > lblEl.clientWidth + 1);
          var box;
          if (mr && mr.width > 0 && mr.height > 0) {
            box = { l: mr.left, r: mr.right, t: mr.top, b: mr.bottom };
            if (lr && lr.width > 0 && lr.height > 0) {
              box = { l: Math.min(box.l, lr.left), r: Math.max(box.r, lr.right), t: Math.min(box.t, lr.top), b: Math.max(box.b, lr.bottom) };
            }
          } else {
            var estW = Math.max(44, Math.round(28 + String(rg.name).length * 7.8));
            var estH = 44;
            var lx = anc === "left" ? pt.x : anc === "right" ? pt.x - estW : pt.x - estW / 2;
            var ty = anc === "top" ? pt.y : anc === "bottom" ? pt.y - estH : pt.y - estH / 2;
            box = { l: lx, r: lx + estW, t: ty, b: ty + estH };
          }
          var blocked = truncated || (box.l < 4 || box.r > W - 4 || box.t < topLim || box.b > botLim);
          if (!blocked) {
            for (var hi = 0; hi < hud.length; hi++) { if (rectsIntersect(box, hud[hi], 6)) { blocked = true; break; } }
          }
          if (!blocked) {
            for (var pj = 0; pj < placed.length; pj++) { if (rectsIntersect(box, placed[pj], 6)) { blocked = true; break; } }
          }
          if (!blocked) {
            placed.push(box);
            overviewRegions.push({ region: rg, el: el, marker: marker, box: box });
            overviewVisibleRegions.push({ id: rg.id, name: rg.name, anchor: rg.anchor, el: el, box: box, mode: "map" });
            placedOne = true;
            break;
          }
          try { if (marker && marker.remove) marker.remove(); } catch (e) {}
        }
        if (!placedOne) { allFitOnMap = false; break; }
      }
    }

    if (!allFitOnMap || overviewVisibleRegions.length !== regions.length) {
      mountRegionsFallback(regions, W, H, hud);
    }
    lastPinHudSig = hudSigFor(W, H, hud);
    return overviewVisibleRegions.slice();
  }

  function layoutStatewidePins() {
    clearStatewidePins();
    if (!statewideOverview || overviewLevel !== "region" || !activeRegionId) return [];
    clearStatewideRegions();
    var SW = window.SalishStatewide;
    if (!SW || !map || typeof map.project !== "function") return [];
    var W = Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1280;
    var H = Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 800;
    var narrow = W <= 480;
    var pad = overviewPaddingFor(W, H);
    var hud = collectHudRects(W, H);
    var raw = getPlacesForActiveRegion(activeRegionId, Date.now());
    var sorted = raw.slice().sort(function (a, b) { return (a.priority || 99) - (b.priority || 99); });
    var placed = [];
    var placedIds = Object.create(null);

    function tryPlace(p) {
      if (!p || !p.id || placedIds[p.id]) return false;
      if (!p.name || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false;
      var pt = map.project([p.lon, p.lat]);
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
      var lbl = pinLabelFor(p, narrow);
      var anchors = pt.x < 72 ? ["left", "center", "bottom", "top"]
        : pt.x > W - 72 ? ["right", "center", "bottom", "top"]
        : (pt.x > W * 0.55 && pt.y > H * 0.45) ? ["center", "right", "bottom", "top", "left"]
        : ["center", "bottom", "top", "left", "right"];
      var topLim = hud.length ? 4 : Math.max(8, pad.top - 12);
      var botLim = hud.length ? H - 4 : H - Math.max(8, pad.bottom - 12);

      for (var ai = 0; ai < anchors.length; ai++) {
        var anc = anchors[ai];
        var el = document.createElement("button");
        el.type = "button";
        el.className = "st-wa-pin";
        el.setAttribute("data-wa-place-id", String(p.id));
        el.setAttribute("data-region", String(p.region || ""));
        el.setAttribute("data-wa-region", String(p.region || ""));
        el.setAttribute("data-browse-region", String(p.browse_region || activeRegionId || ""));
        el.setAttribute("data-wa-basin", String(p.basin || ""));
        el.title = String(p.name);
        el.innerHTML = '<span class="st-wa-pin-dot" aria-hidden="true"></span><span class="st-wa-pin-lbl">' + esc(lbl) + '</span>';
        el.addEventListener("click", function (ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          openStatewidePlace(p);
        });
        var marker = new maplibregl.Marker({ element: el, anchor: anc }).setLngLat([p.lon, p.lat]).addTo(map);
        el.setAttribute("aria-label", p.name + " · " + String(p.region || "WA") + " · " + (p.access_type || "Public access") + ". Open details");
        var mr = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
        var lblEl = el.querySelector && el.querySelector(".st-wa-pin-lbl");
        var lr = lblEl && typeof lblEl.getBoundingClientRect === "function" ? lblEl.getBoundingClientRect() : null;
        var box;
        if (mr && mr.width > 0 && mr.height > 0) {
          box = { l: mr.left, r: mr.right, t: mr.top, b: mr.bottom };
          if (lr && lr.width > 0 && lr.height > 0) {
            box = { l: Math.min(box.l, lr.left), r: Math.max(box.r, lr.right), t: Math.min(box.t, lr.top), b: Math.max(box.b, lr.bottom) };
          }
        } else {
          var estW = Math.max(44, Math.min(230, Math.round(24 + lbl.length * (narrow ? 6.8 : 7.8))));
          var estH = 44;
          var lx = anc === "left" ? pt.x : anc === "right" ? pt.x - estW : pt.x - estW / 2;
          var ty = anc === "top" ? pt.y : anc === "bottom" ? pt.y - estH : pt.y - estH / 2;
          box = { l: lx, r: lx + estW, t: ty, b: ty + estH };
        }
        var blocked = (box.l < 4 || box.r > W - 4 || box.t < topLim || box.b > botLim);
        if (!blocked) {
          for (var i = 0; i < hud.length; i++) { if (rectsIntersect(box, hud[i], 6)) { blocked = true; break; } }
        }
        if (!blocked) {
          for (var j = 0; j < placed.length; j++) { if (rectsIntersect(box, placed[j], 4)) { blocked = true; break; } }
        }
        if (!blocked) {
          placed.push(box);
          placedIds[p.id] = true;
          overviewPins.push({ place: p, el: el, marker: marker, box: box });
          overviewVisiblePins.push({ id: p.id, name: p.name, region: p.region, browse_region: p.browse_region || activeRegionId, basin: p.basin, lat: p.lat, lon: p.lon, box: box, el: el });
          return true;
        }
        try { if (marker && marker.remove) marker.remove(); } catch (e) {}
      }
      return false;
    }

    for (var m = 0; m < sorted.length; m++) tryPlace(sorted[m]);
    lastPinHudSig = hudSigFor(W, H, hud);
    return overviewVisiblePins.slice();
  }

  function layoutOverviewControls() {
    if (!statewideOverview || !overviewLevel) {
      clearStatewideRegions();
      clearStatewidePins();
      hideOverviewBar();
      return [];
    }
    if (overviewLevel === "region") return layoutStatewidePins();
    return layoutStatewideRegions();
  }

  var lastPinHudSig = "";
  function hudSigFor(W, H, hud) {
    var s = (overviewLevel || "none") + ":" + (activeRegionId || "") + ":" + W + "x" + H + "|";
    for (var i = 0; i < hud.length; i++) {
      s += Math.round(hud[i].l) + "," + Math.round(hud[i].t) + "," + Math.round(hud[i].r) + "," + Math.round(hud[i].b) + ";";
    }
    return s;
  }
  function schedulePinSettleRelayout() {
    if (!statewideOverview) { hideOverviewBar(); return; }
    var myRegToken = regionTransitionToken;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () {
        if (!statewideOverview || myRegToken !== regionTransitionToken) {
          if (!statewideOverview) hideOverviewBar();
          return;
        }
        layoutOverviewControls();
      });
    }
  }

  function fitOverviewBounds() {
    if (!statewideOverview || overviewUserInteracted) return;
    var W = Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1280;
    var H = Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 800;
    var pad = overviewPaddingFor(W, H);
    if (map && typeof map.setPadding === "function") {
      try { map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 }); } catch (e) {}
    }
    var rg = overviewLevel === "region" ? findRegionById(activeRegionId) : null;
    var bounds = (rg && Array.isArray(rg.fit_bounds) && rg.fit_bounds.length === 2) ? rg.fit_bounds : getWaBounds();
    var maxZ = rg ? 10.5 : 8.2;
    if (map && typeof map.fitBounds === "function") {
      try { map.fitBounds(bounds, { padding: pad, duration: 0, maxZoom: maxZ }); } catch (e) {}
    } else if (map && typeof map.jumpTo === "function") {
      var v = computeWaOverviewCamera(W, H, pad);
      map.jumpTo({ center: v.center, zoom: v.zoom });
    }
    if (rg && map && typeof map.getZoom === "function") {
      activeRegionFitZoom = map.getZoom();
    } else {
      activeRegionFitZoom = 0;
    }
  }

  function pickRegion(regionOrId, opts) {
    var id = typeof regionOrId === "string" ? regionOrId : (regionOrId && regionOrId.id);
    var rg = findRegionById(id);
    if (!rg) return false;
    var prevActive = statewideOverview;
    var prevLevel = overviewLevel;
    var histMode = opts && opts.history;
    regionTransitionToken++;
    overviewSelectionToken++;
    overviewEaseInFlight = false;
    statewideOverview = true;
    overviewLevel = "region";
    activeRegionId = rg.id;
    lastPickedRegionId = rg.id;
    overviewUserInteracted = false;
    selectedOverviewTarget = null;
    alertSnapshot = null;
    savedBootAlerts = null;
    window.SalishHome = null;
    closeCardImmediatelyForOverview();
    if (histMode !== "none") {
      var writeKind = (prevActive && prevLevel === "region") ? "replace" : "push";
      writeOverviewHistory(writeKind, rg.id, { stOverviewPlace: undefined });
    }
    clearStatewideRegions();
    clearStatewidePins();
    renderOverviewPrompt();
    fitOverviewBounds();
    syncOverviewLayerQuiet();
    layoutOverviewControls();
    schedulePinSettleRelayout();
    recluster();
    try { window.dispatchEvent(new CustomEvent("salish:overview", { detail: { active: true, level: "region", regionId: rg.id, reason: (opts && opts.reason) || "region" } })); } catch (e) {}
    return true;
  }

  function showAllRegions() {
    var prevId = lastPickedRegionId || activeRegionId;
    enterStatewideOverview({ resetInteraction: true, reason: "all-regions" });
    if (prevId) {
      var targetBtn = overviewVisibleRegions.find(function (r) { return r.id === prevId; }) || overviewVisibleRegions[0];
      if (targetBtn && targetBtn.el && typeof targetBtn.el.focus === "function") {
        try { targetBtn.el.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    return true;
  }

  function enterStatewideOverview(opts) {
    regionTransitionToken++;
    statewideOverview = true;
    overviewLevel = "statewide";
    activeRegionId = null;
    activeRegionFitZoom = 0;
    overviewEaseInFlight = false;
    selectedOverviewTarget = null;
    overviewSelectionToken++;
    if (opts && opts.resetInteraction) overviewUserInteracted = false;
    alertSnapshot = null;
    savedBootAlerts = null;
    window.SalishHome = null;
    if (opts && opts.closeCard) closeCardImmediatelyForOverview();
    if (!opts || opts.history !== "none") {
      writeOverviewHistory("replace", null, { stOverviewPlace: undefined });
    }
    if (map && typeof map.setPadding === "function") {
      try { map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 }); } catch (e) {}
    }
    renderOverviewPrompt();
    if (!opts || opts.fit !== false) fitOverviewBounds();
    syncOverviewLayerQuiet();
    layoutOverviewControls();
    schedulePinSettleRelayout();
    recluster();
    try { window.dispatchEvent(new CustomEvent("salish:overview", { detail: { active: true, level: "statewide", regionId: null, reason: (opts && opts.reason) || "enter" } })); } catch (e) {}
  }

  function showWashingtonOverview() {
    overviewEaseInFlight = false;
    if (typeof setLayersOpen === "function") setLayersOpen(false, false);
    closeCardImmediatelyForOverview();
    if (map && typeof map.setPadding === "function") {
      try { map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 }); } catch (e) {}
    }
    enterStatewideOverview({ resetInteraction: true, reason: "show-wa" });
    return true;
  }

  function exitStatewideOverview(reason, detail) {
    if (!statewideOverview) return false;
    regionTransitionToken++;
    statewideOverview = false;
    overviewLevel = null;
    activeRegionId = null;
    activeRegionFitZoom = 0;
    overviewUserInteracted = true;
    if (detail && detail !== selectedOverviewTarget && Number.isFinite(detail.lat) && Number.isFinite(detail.lon) && (reason === "search" || reason === "town" || reason === "place")) {
      selectedOverviewTarget = {
        lat: detail.lat,
        lon: detail.lon,
        region: detail.region || (detail.lon > -121.0 ? "east" : "west"),
        basin: detail.basin || "",
        is_marine: typeof detail.is_marine === "boolean" ? detail.is_marine : (detail.kind === "hole" || detail.lon <= -122.0),
        name: detail.name || "",
        id: detail.id || "",
        token: ++overviewSelectionToken
      };
    }
    clearStatewideRegions();
    clearStatewidePins();
    alertSnapshot = null;
    savedBootAlerts = null;
    renderOverviewPrompt();
    syncOverviewLayerQuiet();
    recluster();
    try { window.dispatchEvent(new CustomEvent("salish:overview", { detail: Object.assign({ active: false, level: null, regionId: null, reason: reason || "exit" }, detail || {}) })); } catch (e) {}
    paintHome();
    if (window.SalishWeather && typeof window.SalishWeather.refresh === "function") window.SalishWeather.refresh();
    return true;
  }

  function setSelectedOverviewTarget(detail) {
    overviewSelectionToken++;
    if (detail && Number.isFinite(detail.lat) && Number.isFinite(detail.lon)) {
      selectedOverviewTarget = {
        lat: detail.lat,
        lon: detail.lon,
        region: detail.region || (detail.lon > -121.0 ? "east" : "west"),
        basin: detail.basin || "",
        is_marine: typeof detail.is_marine === "boolean" ? detail.is_marine : (detail.kind === "hole" || detail.lon <= -122.0),
        name: detail.name || "",
        id: detail.id || "",
        token: overviewSelectionToken
      };
    } else {
      selectedOverviewTarget = null;
    }
    if (!statewideOverview) {
      alertSnapshot = null;
      savedBootAlerts = null;
      paintHome();
      if (window.SalishWeather && typeof window.SalishWeather.refresh === "function") window.SalishWeather.refresh();
    }
    return selectedOverviewTarget ? Object.assign({}, selectedOverviewTarget) : null;
  }

  function clearSelectedOverviewTarget() {
    selectedOverviewTarget = null;
    overviewSelectionToken++;
  }

  function checkBasinValidatedZoomExit() {
    if (!statewideOverview || overviewLevel !== "region" || !overviewUserInteracted || selectedOverviewTarget || !map || typeof map.getZoom !== "function" || typeof map.getCenter !== "function") return false;
    var minExitZoom = Math.max(OVERVIEW_ZOOM_EXIT_MIN, activeRegionFitZoom + 0.8);
    if (map.getZoom() < minExitZoom) return false;
    var c = map.getCenter();
    var SW = window.SalishStatewide;
    var basin = SW && typeof SW.validateBasinForPoint === "function" ? SW.validateBasinForPoint(c.lat, c.lng) : null;
    if (!basin || basin.valid !== true) return false;
    // Basin zoom is already centered on map.getCenter() — keep selectedOverviewTarget null so later navigation never sticks to the old zoom basin.
    selectedOverviewTarget = null;
    overviewSelectionToken++;
    return exitStatewideOverview("basin-zoom", { lat: c.lat, lon: c.lng, basin: basin });
  }

  ["dragstart", "rotatestart", "pitchstart", "zoomstart"].forEach(function (evName) {
    map.on(evName, function (e) {
      if (e && e.originalEvent) {
        overviewUserInteracted = true;
        overviewEaseInFlight = false;
        clearSelectedOverviewTarget();
        if (statewideOverview) syncOverviewLayerQuiet();
      }
    });
  });
  map.on("zoomend", function () {
    if (statewideOverview) {
      syncOverviewLayerQuiet();
      if (!checkBasinValidatedZoomExit()) layoutOverviewControls();
    } else {
      hideOverviewBar();
    }
  });
  map.on("moveend", function () {
    overviewEaseInFlight = false;
    if (statewideOverview) {
      syncOverviewLayerQuiet();
      if (!checkBasinValidatedZoomExit()) layoutOverviewControls();
      return;
    }
    hideOverviewBar();
    paintHome();
  });
  var popRestoreGen = 0;
  window.addEventListener("popstate", function (e) {
    clearSelectedOverviewTarget();
    overviewSelectionToken++;
    var st = (e && typeof e === "object" && "state" in e) ? e.state : (function () {
      try { var h = typeof history !== "undefined" ? history : (window && window.history); return h ? h.state : null; } catch (err) { return null; }
    })();
    if (st && typeof st === "object" && Object.prototype.hasOwnProperty.call(st, "stOverviewRegion")) {
      popRestoreGen++;
      var regId = validOverviewRegionId(st.stOverviewRegion);
      if (regId) {
        pickRegion(regId, { history: "none", reason: "popstate" });
      } else {
        enterStatewideOverview({ resetInteraction: true, closeCard: true, reason: "popstate-fallback", history: "none" });
      }
      return;
    }
    if (st && typeof st === "object" && typeof st.stOverviewPlace === "string" && st.stOverviewPlace) {
      popRestoreGen++;
      var SW = window.SalishStatewide;
      var pl = SW && typeof SW.getPlaceById === "function" ? SW.getPlaceById(st.stOverviewPlace) : null;
      if (pl) {
        openStatewidePlace(pl, { history: "none" });
        return;
      }
    }
    if (statewideOverview && overviewLevel === "region") {
      enterStatewideOverview({ resetInteraction: true, closeCard: true, reason: "popstate", history: "none" });
    }
    var myPopGen = ++popRestoreGen;
    Promise.resolve().then(function () {
      if (myPopGen !== popRestoreGen) return;
      var _tp = typeof tripPoints !== "undefined" ? tripPoints : null;
      var _slug = typeof areaSlug === "function" ? areaSlug(location.search) : "";
      var popLake = (st && typeof st.stLakeTrip === "string" && st.stLakeTrip) ||
        (_tp && _slug && _tp.find(_slug) ? _slug : null);
      if (popLake && _tp && typeof _tp.open === "function") {
        _tp.open(popLake, { preserveCamera: true, fromPop: true });
        return;
      }
      var _cleanRef = typeof cleanCardRef === "function" ? cleanCardRef : function () { return null; };
      var _card = typeof card !== "undefined" ? card : null;
      var _activeRef = typeof activeCardRef !== "undefined" ? activeCardRef : null;
      var _activePlaceCtx = typeof activePlaceCtx !== "undefined" ? activePlaceCtx : null;
      var popRef = _cleanRef(st && st.stMapCard) ||
        (window.SalishIntent && typeof window.SalishIntent.read === "function" && _cleanRef(window.SalishIntent.read().request));
      if (popRef) {
        var cardIsOpen = typeof isCardOpenOrOpening === "function" ? isCardOpenOrOpening() : !!(_card && !_card.hidden);
        if (!_activeRef || _activeRef.kind !== popRef.kind || _activeRef.id !== popRef.id || !cardIsOpen) {
          if (typeof popstateRestoring !== "undefined") popstateRestoring = true;
          var clearPop = function () {
            if (myPopGen === popRestoreGen && typeof popstateRestoring !== "undefined") popstateRestoring = false;
          };
          try {
            if (popRef.kind === "hole" && window.SalishHotspots && typeof window.SalishHotspots.open === "function") {
              Promise.resolve(window.SalishHotspots.open(popRef.id, function () { return myPopGen === popRestoreGen; })).finally(clearPop);
            } else if (popRef.kind === "water" && window.SalishWaters && typeof window.SalishWaters.openCard === "function") {
              Promise.resolve(window.SalishWaters.openCard(popRef.id, true)).finally(clearPop);
            } else if (popRef.kind === "place" && window.SalishPlaces && typeof window.SalishPlaces.openById === "function") {
              Promise.resolve(window.SalishPlaces.openById(popRef.id, true)).finally(clearPop);
            } else if (popRef.kind === "station" && typeof window.SalishOpenCurrent === "function") {
              if (typeof predData !== "undefined" && predData) {
                window.SalishOpenCurrent(popRef.id, true);
                clearPop();
              } else {
                window.addEventListener("salish:predictions", function () {
                  if (myPopGen !== popRestoreGen) return;
                  if (typeof popstateRestoring !== "undefined") popstateRestoring = true;
                  try { window.SalishOpenCurrent(popRef.id, true); } finally { clearPop(); }
                }, { once: true });
                clearPop();
              }
            } else clearPop();
          } catch (err) { clearPop(); }
        } else if (_activePlaceCtx && window.SalishIntent && typeof window.SalishIntent.syncPlace === "function") {
          window.SalishIntent.syncPlace(_activePlaceCtx);
        }
      } else if (_card && !_card.hidden) {
        if (typeof closeCard === "function") closeCard({ fromPop: true });
      }
    });
  });
  window.addEventListener("salish:area", function () {
    clearSelectedOverviewTarget();
  });
  window.addEventListener("salish:activity", function (e) {
    if (!(e && e.detail && e.detail.place)) overviewSelectionToken++;
  });
  window.addEventListener("salish:card-close", function () {
    overviewSelectionToken++;
  });
  window.addEventListener("pointerdown", function () {
    overviewSelectionToken++;
  }, true);
  window.addEventListener("salish:card", function (e) {
      var d = e && e.detail;
      if (!selectedOverviewTarget || !d || !Number.isFinite(d.lat) || !Number.isFinite(d.lon)) {
        overviewSelectionToken++;
        return;
      }
      if (Math.abs(d.lat - selectedOverviewTarget.lat) > 0.02 || Math.abs(d.lon - selectedOverviewTarget.lon) > 0.02) {
        selectedOverviewTarget = null;
        overviewSelectionToken++;
      }
  });
  window.addEventListener("keydown", function (e) {
    if (!e || e.key !== "Escape") return;
    if (!card || card.hidden) {
      overviewSelectionToken++;
      var lp = document.getElementById && document.getElementById("layers");
      if (statewideOverview && overviewLevel === "region" && (!lp || lp.hidden)) {
        showAllRegions();
      }
    }
  }, true);
  window.addEventListener("salish:lake-trip", function (e) {
    var p = e && e.detail && tripPoints && tripPoints.find(e.detail.id);
    if (!p) return;
    overviewUserInteracted = true;
    setSelectedOverviewTarget(p);
    if (statewideOverview) exitStatewideOverview("water", p);
  });
  window.addEventListener("salish:town", function (e) {
    overviewUserInteracted = true;
    var d = e && e.detail;
    if (statewideOverview) {
      if (d && Number.isFinite(d.lat) && Number.isFinite(d.lon)) {
        selectedOverviewTarget = { lat: d.lat, lon: d.lon, region: d.lon > -121.0 ? "east" : "west", basin: "", is_marine: d.lon <= -122.0, name: d.name || "", id: "", token: ++overviewSelectionToken };
      }
      exitStatewideOverview("town", d);
    } else if (d && Number.isFinite(d.lat) && Number.isFinite(d.lon)) {
      setSelectedOverviewTarget({ lat: d.lat, lon: d.lon, name: d.name || "", kind: "town", is_marine: d.lon <= -122.0 });
    } else {
      clearSelectedOverviewTarget();
    }
    if (d && (d.name === "Neah Bay" || d.name === "Westport")) {
      var port = coastTown(d.name === "Neah Bay" ? "neah-bay" : "westport");
      if (port) coastCard(port);
    }
  });
  window.addEventListener("resize", function () {
    if (statewideOverview) {
      if (!overviewUserInteracted) fitOverviewBounds();
      layoutOverviewControls();
    }
  });
  window.addEventListener("salish:statewide-ready", function () {
    if (statewideOverview) layoutOverviewControls();
  });
  document.addEventListener("DOMContentLoaded", function () {
    if (statewideOverview) layoutOverviewControls();
  });

  map.on("load", function () {
    if (!statewideOverview) { hideOverviewBar(); return; }
    syncOverviewLayerQuiet();
    layoutOverviewControls();
    schedulePinSettleRelayout();
  });
  map.on("styledata", function () {
    if (statewideOverview) syncOverviewLayerQuiet();
  });
  map.on("idle", function () {
    if (!statewideOverview) { hideOverviewBar(); return; }
    syncOverviewLayerQuiet();
    var W = Number.isFinite(window.innerWidth) && window.innerWidth > 0 ? window.innerWidth : 1280;
    var H = Number.isFinite(window.innerHeight) && window.innerHeight > 0 ? window.innerHeight : 800;
    var sig = hudSigFor(W, H, collectHudRects(W, H));
    if (sig !== lastPinHudSig) layoutOverviewControls();
  });
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
    document.fonts.ready.then(function () { if (statewideOverview) layoutOverviewControls(); }).catch(function () {});
  }
  if (statewideOverview) {
    renderOverviewPrompt();
    fitOverviewBounds();
    syncOverviewLayerQuiet();
    layoutOverviewControls();
    schedulePinSettleRelayout();
  }

  window.SalishOverview = {
    isActive: function () { return !!statewideOverview; },
    getLevel: function () { return overviewLevel; },
    getActiveRegion: function () { return activeRegionId; },
    pickRegion: pickRegion,
    showAllRegions: showAllRegions,
    enter: enterStatewideOverview,
    showWashington: showWashingtonOverview,
    exit: exitStatewideOverview,
    cancelPending: function () { overviewSelectionToken++; regionTransitionToken++; },
    setTarget: setSelectedOverviewTarget,
    clearTarget: clearSelectedOverviewTarget,
    syncQuietLayers: syncOverviewLayerQuiet,
    getTarget: function () { return selectedOverviewTarget ? Object.assign({}, selectedOverviewTarget) : null; },
    pickPlace: function (placeOrId) {
      var p = placeOrId;
      if (typeof p === "string") {
        var SW = window.SalishStatewide;
        p = (SW && typeof SW.getPlaceById === "function" && SW.getPlaceById(p)) ||
          (overviewVisiblePins.find(function (x) { return x.id === p; }));
      }
      return openStatewidePlace(p);
    },
    getVisibleRegions: function () { return overviewVisibleRegions.slice(); },
    getVisiblePins: function () { return overviewVisiblePins.slice(); },
    getBounds: getWaBounds,
    computeOverviewCamera: computeWaOverviewCamera,
    layoutPins: layoutOverviewControls,
    hasUserInteracted: function () { return !!overviewUserInteracted; }
  };
  map.on("click", function (e) {
    // Taps on add-on map layers (window.SalishTapLayers) open their own card; don't close it.
    var tl = (window.SalishTapLayers || []).filter(function (l) { return map.getLayer(l); });
    if (tl.length && map.queryRenderedFeatures(e.point, { layers: tl }).length) return;
    if (!card.hidden) closeCard();
  });

  // Time machine: repaint everything that depends on "now" when the viewed moment changes.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    showMoon();
    if (!predData) { if (bootRows) refreshBootRows(); return; }
    Object.keys(currentEls).forEach(paintMarker);
    paintHome();
    refreshCurrentCard();
  });
  function refreshCurrentCard() {
    var cardOpen = typeof isCardOpenOrOpening === "function" ? isCardOpenOrOpening() : !!(card && !card.hidden);
    if (openCurrent && cardOpen) {
      var id = openCurrent, openSeq = typeof cardAnimToken !== "undefined" ? cardAnimToken : 0, st = predData.currents[id], sc = card.querySelector(".card-scroll"), top = sc ? sc.scrollTop : card.scrollTop;
      if (!st || st.status !== "ok") {
        mountCardChrome('<div class="body" role="status">Current predictions unavailable for this station. Check NOAA CO-OPS.</div>');
        return;
      }
      mountCardChrome(currentCard(id, st));
      wireCurrent(id, openSeq);
      if (window.SalishEmergency && window.SalishEmergency.hydrateReconCard) {
        var stMa = ({ PUG1606: "9", PCT1496: "9", PUG1509: "10", PUG1515: "10" })[id] || "";
        window.SalishEmergency.hydrateReconCard(card, { kind: "station", id: "station:" + id, marineArea: stMa, name: st.spot }, function () {
          var seqOk = typeof cardAnimToken === "undefined" || cardAnimToken === openSeq;
          var openOk = typeof isCardOpenOrOpening === "function" ? isCardOpenOrOpening() : !!(card && !card.hidden);
          return openCurrent === id && seqOk && openOk;
        });
      }
      if (window.SalishSpecies) window.SalishSpecies.render(card);
      try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: st.lat, lon: st.lon, el: card, openSeq: openSeq, ref: typeof activeCardRef !== "undefined" ? activeCardRef : null, placeCtx: typeof activePlaceCtx !== "undefined" ? activePlaceCtx : null, isMarine: true } })); } catch (e) { /* old browser */ }
      var sc2 = card.querySelector(".card-scroll");
      if (sc2) sc2.scrollTop = top;
    }
  }
  // For today.js: open a current station's card, and read a station's state at a moment.
  window.SalishOpenCurrent = showCurrent;
  window.SalishCurrentState = function (id, t) { var st = predData && predData.currents[id]; return st && st.status === "ok" ? currentState(st, t == null ? NOW() : t) : null; };

  var srcLink = document.getElementById("sheetSrcLink"), srcBox = document.getElementById("sheetSources");
  if (srcLink && srcBox) srcLink.addEventListener("click", function (e) { e.preventDefault(); srcBox.open = true; srcBox.scrollIntoView({ block: "nearest" }); });
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.src-open");
    if (!a) return;
    e.preventDefault();
    var box = a.parentNode && a.parentNode.nextElementSibling;
    if (box && box.classList.contains("srcbox")) { box.open = true; box.scrollIntoView({ block: "nearest" }); }
  });
  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
