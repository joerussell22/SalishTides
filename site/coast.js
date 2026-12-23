// SalishTides ocean coast (Westport / Grays Harbor MA 2 first; Ilwaco MA 1,
// La Push MA 3, Neah Bay MA 4). Cards only — ZERO new map overlays.
//
// Reads ./data/coast.json (built by scripts/fetch_coast.py from official NWS,
// USCG District 13 AllBars.xml, and NOAA NDBC wave buoys).
// Renders inside coastal launch cards (data-coast-bar / data-wave-buoy /
// data-ocean-area) and coastal current station cards (e.g. PCT1291, PCT1316):
//   1. BAR SAFETY LINE (Grays Harbor Bar #1 safety item): official USCG bar
//      restrictions + NWS bar forecast (PZZ110 / PZZ210) with "as of" PT time.
//      FAIL-CLOSED: stale or offline/cached readings are HIDDEN; never displays
//      stale bar status as current.
//   2. NDBC WAVE BUOY (e.g. 46211 Grays Harbor): height (ft/m), period (s),
//      direction, "as of" PT time. Hidden when stale (> 4 h) or offline.
//   3. LOCAL TIDE CHART + GRAYS HARBOR CURRENTS (launch cards): reuses
//      window.SalishTideChart (Westport 9441102 + PCT1291).
//   4. OCEAN SPECIES (WDFW links only — never stated seasons or bag limits).
// Charter links are NOT drawn here; site/affiliate.js handles FishingBooker WA
// (hidden until Joe configures link_template).
(function () {
  "use strict";
  var HOUR = 3600000;
  var STALE_USCG_H = 6, STALE_NWS_H = 12, STALE_BUOY_H = 4, STALE_ALERTS_H = 1;
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var FALLBACK_BARS = {
    "grays-harbor": { name: "Grays Harbor Bar", uscg_station: "USCG Station Grays Harbor", uscg_phone: "206-815-6661 / 360-268-0622", uscg_radio: "VHF Ch 16 / 22A · 1610 AM", uscg_lights: "Flashing amber bar-restriction lights at Westhaven Cove and Westport boat ramp" },
    "columbia-river": { name: "Columbia River Bar", uscg_station: "USCG Station Cape Disappointment", uscg_phone: "206-815-6678", uscg_radio: "VHF Ch 16 / 22A" },
    "quillayute-river": { name: "Quillayute River Bar", uscg_station: "USCG Station Quillayute River", uscg_phone: "206-815-6960", uscg_radio: "VHF Ch 16 / 22A" }
  };
  var FALLBACK_CUR = {
    PCT1291: { barId: "grays-harbor", buoyId: "46211", areaId: "2", unitId: "ma:2-2" },
    PCT1316: { barId: "grays-harbor", buoyId: "46211", areaId: "2", unitId: "ma:2-2" }
  };
  var data = null, fromCache = false, loadFailed = false;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function compass(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16]; }
  function ageH(iso) { var t = Date.parse(iso || ""); return isFinite(t) ? (Date.now() - t) / HOUR : Infinity; }
  function ptTime(iso) {
    var t = Date.parse(iso || "");
    if (!isFinite(t)) return "";
    var o = { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" };
    if (Date.now() - t > 18 * HOUR) { o.month = "short"; o.day = "numeric"; }
    return new Date(t).toLocaleString("en-US", o) + " PT";
  }
  function isOffline() { return navigator.onLine === false || fromCache || loadFailed || !data || data.status !== "ok"; }
  function km(aLat, aLon, bLat, bLon) {
    var r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos((aLat + bLat) / 2 * r), y = (bLat - aLat) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }

  var css = document.createElement("style");
  css.id = "coast-css";
  css.textContent = [
    ".cst-bar{margin:12px 0 0;padding:11px 12px;border-radius:12px;border:1px solid rgba(224,168,79,.48);background:rgba(224,168,79,.11);font-size:13.5px;line-height:1.4}",
    ".cst-bar.warn{border-color:rgba(224,90,79,.6);background:rgba(224,90,79,.14)}",
    ".cst-bar .cst-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#F2C46B}",
    ".cst-bar.warn .cst-h{color:#F08A80}",
    ".cst-bar .cst-h span{font-weight:600;letter-spacing:0;text-transform:none;color:var(--muted)}",
    ".cst-bar p{margin:0 0 6px}.cst-bar p:last-child{margin-bottom:0}",
    ".cst-bar .cst-al{display:inline-block;margin:0 6px 6px 0;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:700;background:#F26A5E;color:#0F141A}",
    ".cst-bar .cst-meta{font-size:12px;color:var(--muted)}.cst-bar a{color:var(--teal)}",
    ".cst-buoy{margin:10px 0 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(79,163,224,.32);background:rgba(79,163,224,.09);font-size:14px;line-height:1.35}",
    ".cst-buoy .cst-k{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".cst-buoy .cst-v{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}",
    ".cst-buoy .cst-meta{margin:4px 0 0;font-size:12px;color:var(--muted)}.cst-buoy a{color:var(--teal)}",
    ".cst-tide{margin:12px 0 0}",
    ".cst-sp{margin:12px 0 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.035)}",
    ".cst-sp h4{margin:0 0 6px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".cst-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 6px}",
    ".cst-chips a{display:inline-flex;align-items:center;min-height:34px;padding:0 11px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:var(--text);font-size:13px;font-weight:600;text-decoration:none}",
    ".cst-chips a:hover{border-color:var(--teal)}",
    ".cst-sp .cst-meta{margin:0;font-size:12px;line-height:1.4;color:var(--muted)}.cst-sp .cst-meta a{color:var(--teal)}"
  ].join("\n");
  document.head.appendChild(css);

  function link(u, label) { u = safeURL(u); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(label) + "</a>" : esc(label); }

  function renderBar(barId) {
    var bar = (data && data.bars && data.bars[barId]) || FALLBACK_BARS[barId];
    if (!bar) return "";
    var contact = esc(bar.uscg_station) + " <b>" + esc(bar.uscg_phone) + "</b> · " + esc(bar.uscg_radio) +
      (bar.uscg_lights ? " · " + esc(bar.uscg_lights) : "");
    // Fail-closed: offline, missing, or cached copies never render stale bar status.
    if (isOffline() || !(data && data.bars && data.bars[barId])) {
      return '<section class="cst-bar warn" role="status"><p class="cst-h">' + esc(bar.name) + " · Safety</p>" +
        "<p>Live bar forecast and USCG restrictions are hidden offline or unavailable. Check official sources before crossing: " + contact + " · " +
        link("https://www.weather.gov/pqr/allbars", "NWS/USCG Bar Obs") + ".</p></section>";
    }

    var uscg = bar.uscg || {}, nws = bar.nws_forecast || {};
    var alertsFresh = bar.alerts_status === "ok" && ageH(data.generated_utc) <= STALE_ALERTS_H;
    var activeAlerts = alertsFresh ? (bar.alerts || []).filter(function (a) {
      if (!a || !a.event) return false;
      var exp = Date.parse(a.expires_utc || "");
      return isFinite(exp) && exp > Date.now();
    }) : [];
    var uscgFresh = uscg.status === "ok" && ageH(uscg.observed_utc) <= STALE_USCG_H;
    var nwsFresh = nws.status === "ok" && ageH(nws.issued_utc) <= STALE_NWS_H;
    var warn = !uscgFresh || uscg.has_restriction_or_notice || activeAlerts.length > 0 || (nwsFresh && (nws.headlines || []).length > 0);
    var parts = [];

    if (activeAlerts.length) {
      var alMeta = activeAlerts.map(function (a) {
        var bits = [];
        if (a.sent_utc) bits.push("as of " + ptTime(a.sent_utc));
        if (a.expires_utc) bits.push("until " + ptTime(a.expires_utc));
        return '<span class="cst-al">' + esc(a.event) + "</span>" + (bits.length ? '<span class="cst-meta">' + esc(bits.join(" · ")) + "</span>" : "");
      }).join(" ");
      parts.push("<p>" + alMeta + "</p>");
    }
    if (uscgFresh) {
      var resText = uscg.restrictions && uscg.restrictions !== uscg.bar_status ? " (" + uscg.restrictions + ")" : "";
      parts.push("<p><b>USCG bar status:</b> " + esc(uscg.bar_status || "Check USCG") + esc(resText) +
        (uscg.conditions ? " — " + esc(uscg.conditions) : "") +
        '<br><span class="cst-meta">As of ' + esc(ptTime(uscg.observed_utc)) + " · " + link(uscg.page_url, "USCG / NWS Bar Obs") + "</span></p>");
    } else {
      // Hidden when stale: never display expired USCG restrictions/conditions.
      parts.push("<p>Live USCG bar observation is stale or unavailable (hidden). Check " +
        link(uscg.page_url || "https://www.weather.gov/pqr/allbars", "NWS/USCG Bar Obs") + " before crossing.</p>");
    }
    if (nwsFresh && nws.summary) {
      var hl = (nws.headlines || []).length ? "<b>" + esc(nws.headlines.join(" · ")) + ".</b> " : "";
      parts.push("<p><b>NWS " + esc(nws.zone) + " bar forecast:</b> " + hl + esc(nws.summary) +
        '<br><span class="cst-meta">Issued ' + esc(ptTime(nws.issued_utc)) + " · " + link(nws.page_url, "NWS forecast") + "</span></p>");
    } else if (!nws.note) {
      parts.push("<p>NWS " + esc(nws.zone || "bar") + " forecast unavailable or stale (hidden) — check " +
        link(nws.page_url || "https://www.weather.gov/sew/", "NWS forecast") + ".</p>");
    }
    parts.push('<p class="cst-meta">Verify live before crossing: ' + contact + ".</p>");
    return '<section class="cst-bar' + (warn ? " warn" : "") + '" role="status"><p class="cst-h">' + esc(bar.name) + ' · Safety<span>official NWS &amp; USCG</span></p>' + parts.join("") + "</section>";
  }

  function renderBuoy(buoyId) {
    var b = data && data.buoys && data.buoys[buoyId];
    var page = (b && b.page_url) || ("https://www.ndbc.noaa.gov/station_page.php?station=" + encodeURIComponent(String(buoyId).toLowerCase()));
    var label = (b && b.name) ? ("NDBC " + buoyId + " · " + b.name) : ("NDBC " + buoyId);
    if (isOffline() || !b || b.status !== "ok" || ageH(b.observed_utc) > STALE_BUOY_H) {
      return '<section class="cst-buoy"><p class="cst-k">Ocean wave buoy<span>' + esc(label) + "</span></p>" +
        '<p class="cst-meta">Live wave reading is stale or unavailable (hidden). Check ' + link(page, "NOAA NDBC " + buoyId) + ".</p></section>";
    }
    var bits = [];
    if (b.wvht_ft != null) bits.push(b.wvht_ft.toFixed(1) + " ft");
    if (b.dpd_s != null) bits.push("at " + Math.round(b.dpd_s) + " s");
    if (b.mwd_deg != null) bits.push("(" + compass(b.mwd_deg) + " " + b.mwd_deg + "°)");
    var sub = [];
    if (b.wvht_m != null) sub.push(b.wvht_m.toFixed(1) + " m");
    if (b.apd_s != null) sub.push("avg period " + b.apd_s.toFixed(1) + " s");
    if (b.water_temp_f != null) sub.push("water " + Math.round(b.water_temp_f) + "°F");
    return '<section class="cst-buoy"><p class="cst-k">Ocean wave buoy<span>' + esc(label) + "</span></p>" +
      '<div class="cst-v">Waves (sig. height) ' + esc(bits.join(" ")) + "</div>" +
      '<p class="cst-meta">' + (sub.length ? esc(sub.join(" · ")) + " · " : "") + "As of " + esc(ptTime(b.observed_utc)) + " · " + link(page, "NOAA NDBC " + buoyId) + "</p></section>";
  }

  function renderSpecies(areaId, unitId) {
    var areas = (data && data.areas) || {};
    var a = areas[areaId] || areas["2"];
    var sp = (data && data.ocean_species_links) || [
      { label: "Chinook", url: "https://wdfw.wa.gov/species-habitats/species/oncorhynchus-tshawytscha" },
      { label: "Coho", url: "https://wdfw.wa.gov/species-habitats/species/oncorhynchus-kisutch" },
      { label: "Bottomfish", url: "https://wdfw.wa.gov/fishing/regulations/halibut" },
      { label: "Lingcod", url: "https://wdfw.wa.gov/species-habitats/species/ophiodon-elongatus" },
      { label: "Halibut", url: "https://wdfw.wa.gov/species-habitats/species/hippoglossus-stenolepis" },
      { label: "Albacore", url: "https://wdfw.wa.gov/species-habitats/species/thunnus-alalunga" }
    ];
    var title = a ? a.name : ("Marine Area " + areaId);
    var chips = sp.map(function (s) { return '<a href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener">' + esc(s.label) + " ↗</a>"; }).join("");
    var regLinks = a ? [
      link(a.area_url, "WDFW " + title),
      a.harbor_url ? link(a.harbor_url, "WDFW Grays Harbor (2-2)") : "",
      link(a.rules_url, "eRegulations"),
      link(a.emergency_url, "WDFW Emergency Rules")
    ].filter(Boolean).join(" · ") : link("https://wdfw.wa.gov/fishing/regulations", "WDFW Regulations");
    return '<section class="cst-sp"><h4>Ocean species · WDFW links only</h4>' +
      '<div class="cst-chips">' + chips + "</div>" +
      '<p class="cst-meta">' + regLinks + (unitId ? " · unit <code>" + esc(unitId) + "</code>" : "") +
      ". Seasons and limits are never guessed — check WDFW rules and emergency rules before fishing.</p></section>";
  }

  function renderLaunchTide(tideId, currentId) {
    var T = window.SalishTideChart;
    if (!T || !tideId) return "";
    var now = window.SalishTime ? window.SalishTime.now() : Date.now();
    var chart = T.render(tideId, now);
    var cur = currentId ? T.currentLine(currentId, now) : "";
    if (!chart && !cur) return "";
    return '<div class="cst-tide" data-cst-tide="' + esc(tideId) + '"' + (currentId ? ' data-cst-cur="' + esc(currentId) + '"' : "") + ">" + chart + cur + "</div>";
  }

  function refreshLaunchTides() {
    document.querySelectorAll(".cst-tide[data-cst-tide]").forEach(function (el) {
      var T = window.SalishTideChart;
      if (!T) return;
      var now = window.SalishTime ? window.SalishTime.now() : Date.now();
      var chart = T.render(el.getAttribute("data-cst-tide"), now);
      var curId = el.getAttribute("data-cst-cur");
      var cur = curId ? T.currentLine(curId, now) : "";
      el.innerHTML = chart + cur;
    });
  }
  window.addEventListener("salish:predictions", refreshLaunchTides);
  if (window.SalishTime) window.SalishTime.onChange(refreshLaunchTides);

  // Match coastal current stations (e.g. PCT1291, PCT1316) or explicit launch metadata.
  function matchCoast(body, detail) {
    var barId = body.getAttribute("data-coast-bar") || "";
    var buoyId = body.getAttribute("data-wave-buoy") || "";
    var tideId = body.getAttribute("data-tide-station") || "";
    var curId = body.getAttribute("data-current-station") || "";
    var areaId = body.getAttribute("data-ocean-area") || "";
    var unitId = body.getAttribute("data-unit-id") || "";
    if (barId || buoyId || areaId) {
      return { barId: barId, buoyId: buoyId, tideId: tideId, curId: curId, areaId: areaId, unitId: unitId, isLaunch: true };
    }
    if (detail && detail.currentId) {
      if (data && data.bars) {
        var keys = Object.keys(data.bars);
        for (var i = 0; i < keys.length; i++) {
          var b = data.bars[keys[i]];
          if ((b.current_stations || []).indexOf(detail.currentId) >= 0) {
            return { barId: b.id, buoyId: b.wave_buoy || "", tideId: "", curId: "", areaId: (b.marine_areas || [])[0] || "2", unitId: (b.unit_ids || [])[0] || "", isLaunch: false };
          }
        }
      }
      var fb = FALLBACK_CUR[detail.currentId];
      if (fb) return { barId: fb.barId, buoyId: fb.buoyId, tideId: "", curId: "", areaId: fb.areaId, unitId: fb.unitId, isLaunch: false };
    }
    if (detail && detail.lat != null && detail.lon != null && data && data.bars && !body.querySelector(".wpin,.st-pin")) {
      // Fallback for any saltwater card opened right on a coast bar (< 12 km).
      var bkeys = Object.keys(data.bars);
      for (var j = 0; j < bkeys.length; j++) {
        var bar = data.bars[bkeys[j]];
        if (bar.lat != null && km(detail.lat, detail.lon, bar.lat, bar.lon) <= 12) {
          return { barId: bar.id, buoyId: bar.wave_buoy || "", tideId: "", curId: "", areaId: (bar.marine_areas || [])[0] || "2", unitId: "", isLaunch: false };
        }
      }
    }
    return null;
  }

  function onCard(e) {
    var d = e.detail || {}, el = d.el;
    if (!el) return;
    ready.then(function () {
      var body = el.querySelector(".body");
      if (!body || body.querySelector(".cst-wrap")) return;
      var m = matchCoast(body, d);
      if (!m) return;

      var wrap = document.createElement("div");
      wrap.className = "cst-wrap";
      var html = "";
      if (m.barId) html += renderBar(m.barId);
      if (m.buoyId) html += renderBuoy(m.buoyId);
      if (m.isLaunch && m.tideId && !body.querySelector(".tchart")) html += renderLaunchTide(m.tideId, m.curId);
      if (m.areaId) html += renderSpecies(m.areaId, m.unitId);
      if (!html) return;
      wrap.innerHTML = html;

      // Place bar safety & wave buoy high on the card (right after status/age or tide hero),
      // leaving affiliate.js (.money) untouched at the bottom.
      var anchor = body.querySelector(":scope > .ld-facts") || body.querySelector(":scope > .chop") || body.querySelector(":scope > .src");
      if (anchor) body.insertBefore(wrap, anchor);
      else body.appendChild(wrap);
    });
  }
  window.addEventListener("salish:card", onCard);

  var ready = fetch("./data/coast.json", { cache: "no-store" })
    .then(function (r) {
      fromCache = r.headers.get("x-st-from-cache") === "1";
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (d) { data = d; })
    .catch(function () { loadFailed = true; data = null; });

  window.SalishCoast = { ready: ready, data: function () { return data; } };
})();
