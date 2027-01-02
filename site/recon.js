// SalishTides Field Guide Recon Card (Paper & Cover theme, 12-slot answer-first hierarchy).
//
// Hole card 12-slot hierarchy (slots numbered via data-slot-num="1".."12"):
//   1. Header          Name, Marine Area, kind (<= 8 words)
//   2. Answer line     Fraunces serif answer (depth, best tide, typical species, <= 16 words)
//                      + honest NOAA slack prediction / unknown line
//   3. Live strip      4 live chips (slack window, wind, tide, active alert) + muted freshness line
//   4. Typical months  12-month strip per species, explicitly labeled "Typical", current month ringed
//   5. The play        Flood / Ebb toggle with guide-sourced paragraphs
//   6. Facts grid      depth MLLW · rig · shore access · current station
//   7. Field Book      rig & topic drill-through chips (./book.html#...)
//   8. NOAA curves     tide height vs current speed/direction curves + shaded Table 4 slack window
//   9. Conditions now  nearest buoy/wind, tide, active alerts (obs marked current only when scrubbed)
//  10. Hazards & shore hazards + shore access
//  11. Rules           quiet WDFW/DOH links; amber/coral on active emergency rule (with verified date);
//                      ALWAYS keeps unverified, stale, biotoxin, and offline safety warnings visible
//  12. Footer          Save (waypoint/My Water), Share, Sources (<details>), "Planning only — not for navigation."
//
// Exports window.SalishRecon = {
//   render, refreshCurrent, open, close, wire, sourceTag, formatDDM,
//   depthPlateSVG, tier1WordCount, waypoints, isInland
// }
(function () {
  "use strict";
  var WP_KEY = "st-waypoints";
  var HYDRATE_SEQ = 0;
  var BEACH_BIOTOXIN_FALLBACK = "Biotoxin status unknown. Check WA DOH today.";
  var BEACH_STALE_MS = 24 * 3600000;
  var BEACH_TIMEOUT_MS = 10000;
  var activeBeachCards = [];
  var beachLifecycleWired = false;
  var beachReload = null;
  var beachReloadAbort = null;
  var beachReloadGen = 0;
  var beachReconnectPair = null;
  var beachReqGen = 0;
  var beachReconnectPending = false;
  var beachExpTimer = null;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  var WDFW_REGS = "https://wdfw.wa.gov/fishing/regulations";
  var WDFW_EMERG = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var WDFW_ACCESS = "https://wdfw.wa.gov/places-to-go/water-access-sites";
  var DOH_SHELL = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";
  var DOH_FISH = "https://doh.wa.gov/data-and-statistical-reports/washington-tracking-network-wtn/fish-advisories/fish-consumption-advisories-washington-state";
  var SLACK_UNKNOWN = "Slack current unknown here";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeURL(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function ptTime(ms) {
    if (window.SalishTime && window.SalishTime.clock) return window.SalishTime.clock(ms);
    return new Date(ms).toLocaleString("en-US", {
      timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", hour12: true
    });
  }
  function ptMonthYear(ms) {
    if (window.SalishTime && window.SalishTime.pt) {
      var p = window.SalishTime.pt(ms);
      if (p) return { m: p.m, y: p.y };
    }
    var d = new Date(ms);
    return { m: d.getMonth() + 1, y: d.getFullYear() };
  }
  function nowMs() {
    return window.SalishTime && window.SalishTime.now ? window.SalishTime.now() : Date.now();
  }
  function isScrubbed() {
    return !!(window.SalishTime && typeof window.SalishTime.live === "function" && !window.SalishTime.live());
  }
  function isOffline() {
    return typeof navigator !== "undefined" && navigator && navigator.onLine === false;
  }
  function isReconA() {
    return !!((window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn()) ||
      window.__ST_RECON_A);
  }
  var PHOTO_REJECT_RE = /not the\b[^.;]*\b(?:ramp|launch)|historical photo|circa 19|pre[-\s]?rebuild|before.*rebuild|prior to.*rebuild/i;
  var PHOTO_DIST_RE = /~?\s*(\d+(?:\.\d+)?)\s*m\s+from\s+(?:the\s+)?(?:launch|ramp)/i;
  function isEligibleFeaturePhoto(photo) {
    if (!photo || typeof photo !== "object") return false;
    if (!safeURL(photo.url) || !safeURL(photo.page_url)) return false;
    if (!String(photo.author || "").trim() || !String(photo.license || "").trim()) return false;
    if (photo.superseded_by_rebuild) return false;
    var note = String(photo.caption_note != null ? photo.caption_note : (photo.caption || ""));
    var alt = String(photo.alt || "");
    if (PHOTO_REJECT_RE.test(note) || PHOTO_REJECT_RE.test(alt)) return false;
    if (photo.distance_m != null) {
      var dist = +photo.distance_m;
      if (!Number.isFinite(dist) || dist > 50) return false;
    } else {
      var dm = PHOTO_DIST_RE.exec(note) || PHOTO_DIST_RE.exec(alt);
      if (dm) {
        var parsedDist = +dm[1];
        if (!Number.isFinite(parsedDist) || parsedDist > 50) return false;
      }
    }
    return true;
  }
  var reconADateWired = false;
  var activeReconADateCards = [];
  function syncReconADates() {
    if (!isReconA()) return;
    var t = nowMs();
    var text = ptDayLine(t);
    var unverified = hasUnverifiedDateContext();
    var seen = [];
    function applyDate(el) {
      if (!el || seen.indexOf(el) >= 0) return;
      seen.push(el);
      el.textContent = text;
      if (el.setAttribute && el.removeAttribute) {
        if (unverified) el.setAttribute("data-date-unverified", "1");
        else el.removeAttribute("data-date-unverified");
      }
    }
    var kept = [];
    for (var i = 0; i < activeReconADateCards.length; i++) {
      var entry = activeReconADateCards[i];
      if (!entry || !entry.root || (entry.root.isConnected === false)) continue;
      if (entry.cardEl && entry.cardEl.getAttribute && entry.cardEl.getAttribute("data-rb-token") !== entry.token) continue;
      kept.push(entry);
      applyDate(entry.dateEl);
    }
    activeReconADateCards = kept;
    if (typeof document !== "undefined" && document && typeof document.querySelectorAll === "function") {
      var nodes = document.querySelectorAll(".rb-card.rb-a [data-rb-a-date]");
      for (var j = 0; j < nodes.length; j++) applyDate(nodes[j]);
    }
  }
  function registerReconADate(cardEl, root, token) {
    if (!isReconA()) return;
    var dateEl = root && root.querySelector ? root.querySelector("[data-rb-a-date]") : null;
    if (dateEl) {
      activeReconADateCards = activeReconADateCards.filter(function (e) { return e.root !== root; });
      activeReconADateCards.push({ cardEl: cardEl, root: root, dateEl: dateEl, token: token });
    }
    if (reconADateWired) return;
    reconADateWired = true;
    if (window.SalishTime && typeof window.SalishTime.onChange === "function") {
      window.SalishTime.onChange(syncReconADates);
    }
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("salish:time", syncReconADates);
      window.addEventListener("salish:timechange", syncReconADates);
    }
  }
  function ptDayLine(tMs) {
    if (hasUnverifiedDateContext()) return "Date unverified · verify rules for your trip day";
    var clock = window.SalishTime;
    var planDay = clock && typeof clock.planningDay === "function" ? clock.planningDay() : "";
    if (planDay) return "Pacific day: " + planDay + " · " + ptTime(tMs) + " PT";
    var dayStr = new Date(tMs).toLocaleDateString("en-US", {
      timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric"
    });
    return dayStr + " · " + ptTime(tMs) + " PT";
  }
  function buildAnchorCtx(spec, placeId) {
    var kind = (spec && spec.kind) || "place";
    var inland = isInland(kind, spec);
    var wt = "salt";
    if (inland) {
      var rawType = String((spec && (spec.water_type || spec.waterType)) || kind || "").toLowerCase();
      wt = rawType === "river" ? "river" : "lake";
    }
    var isPriv = !!(spec && (spec.private || spec.public === false || spec.isPrivate));
    var lat = spec && spec.lat != null && isFinite(+spec.lat) ? +spec.lat : null;
    var lon = spec && spec.lon != null && isFinite(+spec.lon) ? +spec.lon : null;
    var rawId = String(placeId || (spec && spec.id) || (kind + ":" + ((spec && spec.name) || "")));
    var cleanId = inland ? rawId.replace(/^water:/, "") : rawId;
    return {
      kind: inland ? "water" : kind,
      id: cleanId,
      name: isPriv ? "Private waypoint" : String((spec && spec.name) || ""),
      waterType: wt,
      marineArea: (!inland && spec && spec.marineArea) ? String(spec.marineArea) : "",
      lat: isPriv ? null : lat,
      lon: isPriv ? null : lon,
      unmapped: lat == null || lon == null,
      isPrivate: isPriv,
      currentStation: (!inland && spec && spec.currentStation) ? spec.currentStation : null
    };
  }
  function renderHeadingA(spec, label, tMs, numbered) {
    var kind = spec.kind || "place";
    var inland = isInland(kind, spec);
    var area = !inland && spec.marineArea ? " · MA " + spec.marineArea : "";
    if (canadianBank(spec)) area = " · Canada";
    var subParts = [];
    if (spec.accessLabel) subParts.push(String(spec.accessLabel));
    else if (spec.hand_carry_only) subParts.push("Hand-carry only");
    else if (spec.accessUnknown) subParts.push("Access unverified");
    var subRest = subParts.length ? '<span class="rb-a-sub-extra"> · ' + esc(subParts.join(" · ")) + "</span>" : "";
    var unverified = hasUnverifiedDateContext();
    return '<div class="rb-head-hero rb-a-head"' + (numbered ? ' data-slot="header" data-slot-num="1"' : "") + ">" +
      '<button type="button" class="x" aria-label="Close">×</button>' +
      '<div class="rb-htitle">' +
      '<span class="rb-a-eyebrow">Recon</span>' +
      "<h3>" + esc(spec.name) + "</h3>" +
      '<p class="rb-a-sub"><span class="rb-kind ' + esc(kind) + '">' + esc(label + area) + "</span>" + subRest + "</p>" +
      '<p class="rb-a-day rb-a-date" data-rb-a-date' + (unverified ? ' data-date-unverified="1"' : "") + ">" + esc(ptDayLine(tMs)) + "</p>" +
      "</div></div>";
  }
  function renderReconAMedia(spec, kindLabel, ddm) {
    var photo = (spec && spec.recon && spec.recon.photo) || (spec && spec.photo) || null;
    var kind = (spec && spec.kind) || "place";
    var inland = isInland(kind, spec);
    var locatorTag = !inland && spec.marineArea ? "Marine Area " + spec.marineArea : (inland ? "Inland " + kindLabel : kindLabel);
    var isPriv = !!(spec && (spec.private || spec.public === false || spec.isPrivate));
    var locParts = [];
    if (spec && spec.address) locParts.push(String(spec.address));
    else if (!isPriv && ddm) locParts.push(ddm);
    if (spec && spec.meta) {
      var shortM = shortMetaRest(spec.meta);
      if (shortM && locParts.join(" ").indexOf(shortM) < 0) locParts.push(shortM);
    }
    var locatorSummary = locParts.filter(Boolean).slice(0, 2).join(" · ") || "Reference facts below";
    if (isEligibleFeaturePhoto(photo)) {
      var note = String(photo.caption_note != null ? photo.caption_note : (photo.caption || "")).trim();
      var alt = String(photo.alt || note || ("Reference photo of " + (spec.name || kindLabel))).trim();
      var pageUrl = safeURL(photo.page_url);
      return '<figure class="rb-a-media" data-rb-media="photo" data-media-state="loading">' +
        '<div class="rb-a-media-frame">' +
        '<img class="rb-a-photo-img" src="' + esc(photo.url) + '" alt="' + esc(alt) + '" width="960" height="600" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-rb-media-img="1">' +
        '<div class="rb-a-media-fallback" role="note">' +
        "<b>Reference photo unavailable</b>" +
        "<span>" + esc(locatorTag + " · " + locatorSummary) + "</span>" +
        "</div></div>" +
        '<figcaption class="rb-a-media-cap">' +
        (note ? '<span class="rb-a-cap-note">' + esc(note) + "</span> " : "") +
        '<span class="rb-a-credit-line">Photo: <a class="rb-a-credit" href="' + esc(pageUrl) + '" target="_blank" rel="noopener noreferrer">' +
        esc(String(photo.author).trim() + " · " + String(photo.license).trim()) + " ↗</a></span>" +
        '<span class="rb-a-disclaimer">Reference photo — not current access, permission, tide, or conditions</span>' +
        "</figcaption></figure>";
    }
    return '<div class="rb-a-locator" data-rb-media="locator" data-media-state="compact">' +
      '<strong class="rb-a-locator-tag">' + esc(locatorTag) + "</strong> · " +
      '<span class="rb-a-locator-text">' + esc(locatorSummary) + "</span>" +
      "</div>";
  }
  function buildDecisionFactsA(facts, facilities, adaVal, inland) {
    var out = [], seen = {};
    function push(k, v) {
      var key = String(k || "").trim(), val = String(v == null ? "" : v).trim();
      if (!key || !val) return;
      if (inland && saltRow(key + " " + val)) return;
      var lk = key.toLowerCase();
      if (seen[lk] || out.length >= 4) return;
      seen[lk] = 1;
      out.push({ k: key, v: val });
    }
    (facts || []).forEach(function (f) {
      if (f && f.k && f.v) push(f.k, f.v);
    });
    if (adaVal === true) push("Accessibility", "ADA access listed");
    else if (typeof adaVal === "string" && adaVal.trim()) push("Accessibility", adaVal.trim());
    (facilities || []).forEach(function (f) {
      if (f && f.k && f.v) push(f.k, f.v);
    });
    return out;
  }
  function renderAccessBlockA(spec, facility, markerNote) {
    var parts = [];
    if (facility && markerNote) {
      parts.push(markerNote);
    } else {
      if (markerNote) parts.push(markerNote);
      var addr = String((spec && spec.address) || "").trim();
      var adaVal = spec && spec.ada;
      var adaText = adaVal === true ? "ADA access listed" : (typeof adaVal === "string" && adaVal.trim() ? adaVal.trim() : "");
      var offUrl = safeURL((spec && (spec.official_url || spec.officialUrl)) || "");
      var shoreText = spec && spec.shoreAccess && spec.shoreAccess.text ? String(spec.shoreAccess.text).trim() : "";
      if (addr || adaText || offUrl || shoreText) {
        parts.push('<div class="rb-a-access-card">' +
          "<b>Entrance &amp; access</b>" +
          (addr ? '<p class="rb-a-access-addr">' + esc(addr) + "</p>" : "") +
          (shoreText ? '<p class="rb-a-access-shore">' + esc(shoreText) + "</p>" : "") +
          (adaText ? '<p class="rb-a-access-ada">' + esc(adaText) + "</p>" : "") +
          (offUrl ? '<a class="rb-link" href="' + esc(offUrl) + '" target="_blank" rel="noopener noreferrer">Official site details ↗</a>' : "") +
          "</div>");
      }
    }
    return parts.length ? '<div class="rb-a-access" data-rb-access-block="1">' + parts.join("") + "</div>" : "";
  }
  function renderCondCtaA() {
    return '<div class="rb-a-cta"><button type="button" class="rb-a-cond-btn" data-rb-open-conditions="1" aria-controls="stCondPanel">View conditions →</button></div>';
  }
  function formatDDM(lat, lon) {
    if (!isFinite(lat) || !isFinite(lon)) return "";
    function part(v, pos, neg) {
      var n = Math.round(Math.abs(v) * 60000), d = Math.floor(n / 60000);
      return d + "° " + ((n - d * 60000) / 1000).toFixed(3).padStart(6, "0") + "' " + (v < 0 ? neg : pos);
    }
    return part(lat, "N", "S") + ", " + part(lon, "E", "W");
  }
  // A missing key is a new list. An unreadable key must never be overwritten.
  function readWaypoints() {
    try {
      var value = localStorage.getItem(WP_KEY);
      var list = value === null ? [] : JSON.parse(value);
      return Array.isArray(list) ? list : null;
    } catch (e) { return null; }
  }
  function loadWaypoints() { return readWaypoints() || []; }
  function sameWaypoint(w, spec) {
    if (!w) return false;
    if (w.id === (spec.id || ((spec.kind || "place") + ":" + spec.name))) return true;
    return spec.kind === "launch" && w.kind === "launch" && /^launch:/.test(w.id) &&
      w.name === spec.name && w.lat === +spec.lat && w.lon === +spec.lon;
  }
  function toggleWaypoint(spec, pressed) {
    var list = readWaypoints(), id = spec.id || ((spec.kind || "place") + ":" + spec.name);
    if (!list) return { error: "Can't read My Water. Check this browser's storage and try again." };
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (sameWaypoint(list[i], spec)) { idx = i; break; }
    var add = idx === -1;
    // A second tab or an unconfirmed write may already have made this change.
    // Never turn a retry into the opposite operation.
    if (pressed != null && pressed !== String(!add)) return { added: !add, synced: true };
    if (add) list.push({ id: id, name: spec.name, kind: spec.kind || "place", lat: +spec.lat, lon: +spec.lon, saved_utc: new Date().toISOString() });
    else list.splice(idx, 1);
    var action = add ? "save" : "remove";
    var encoded;
    try {
      encoded = JSON.stringify(list);
      localStorage.setItem(WP_KEY, encoded);
    } catch (e) {
      var help = e && e.name === "QuotaExceededError" ? "Free up browser storage and try again." : "Check this browser's storage and try again.";
      return { error: "Couldn't " + action + " this waypoint. " + help };
    }
    // Some storage implementations silently drop writes. Do not undo a
    // conflicting write from another tab or announce an unverified change.
    try {
      if (localStorage.getItem(WP_KEY) === encoded) {
        // My Water's map pins reread local storage. The event needs no private data.
        try { window.dispatchEvent(new CustomEvent("salish:waypoints")); } catch (e) { /* optional listeners */ }
        return { added: add };
      }
    } catch (e) {
      // Storage access can be revoked between writing and reading back.
    }
    return { error: "Couldn't confirm the " + (add ? "save" : "removal") + ". Check My Water before trying again." };
  }
  function downloadGPX(spec) {
    var x = function (s) { return String(s || "").replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var lat = +spec.lat, lon = +spec.lon;
    if (!isFinite(lat) || !isFinite(lon)) return;
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      "  <metadata><name>" + x(spec.name) + "</name><desc>Planning only — not for navigation.</desc><time>" + new Date().toISOString() + "</time></metadata>\n" +
      '  <wpt lat="' + lat.toFixed(6) + '" lon="' + lon.toFixed(6) + '"><name>' + x(String(spec.name || "Place").slice(0, 18)) + "</name><desc>" + x(spec.meta || spec.name) + "</desc></wpt>\n</gpx>\n";
    var blob = new Blob([doc], { type: "application/gpx+xml" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = String(spec.id || spec.name || "spot").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".gpx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  // ---- Paper & Cover Field Guide CSS (tokens --st-*, Fraunces display, Inter tabular numerals) ----
  var css = [
    ".rb-card{background:var(--st-board-elevated,#F8F3E6);color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27));font-family:var(--st-font-sans,Inter,system-ui,sans-serif);border-radius:var(--st-radius-card,12px)}",
    ".rb-head-hero{position:relative;height:auto;min-height:104px;display:flex;align-items:flex-end;overflow:hidden;background:var(--st-board-bg,#12362F)}",
    ".rb-head-hero .img{position:absolute;inset:0;background-size:cover;background-position:center}",
    ".rb-head-hero .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,26,23,.22) 0%,rgba(10,26,23,.92) 100%)}",
    ".rb-head-hero .x{position:absolute;top:10px;right:10px;z-index:1;width:44px;height:44px;border-radius:50%;border:1px solid rgba(239,231,211,.36);background:rgba(10,26,23,.78);color:var(--st-on-canvas,#EFE7D3);font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center}",
    ".rb-head-hero .x:focus-visible,.rb-btn:focus-visible,.rb-pill:focus-visible,.rb-fold>summary:focus-visible,.rb-link:focus-visible,.rb-access-note a:focus-visible,.rb-station .tap-link:focus-visible,.rb-play-tab:focus-visible{outline:2px solid var(--st-focus-ring,var(--st-accent-brass,#C9A441));outline-offset:2px}",
    ".rb-head-hero .rb-htitle{position:relative;inset:auto;padding:10px 64px 10px 16px;overflow-wrap:anywhere;color:var(--st-on-canvas,#EFE7D3)}",
    ".rb-kind{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:9999px;font:700 12px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);letter-spacing:.06em;text-transform:uppercase;color:var(--st-cta-ink,#F8F3E6);background:var(--st-cta-bg,#12362F)}",
    ".rb-kind.hole{background:var(--st-accent-brass,#C9A441);color:#1B2B27}",
    ".rb-kind.launch,.rb-kind.pier,.rb-kind.river{background:var(--st-tide,#1F7F78);color:#F8F3E6}",
    ".rb-kind.beach{background:var(--st-coral,#C9573B);color:#F8F3E6}",
    ".rb-kind.lake{background:var(--st-ebb,#5C7FA3);color:#F8F3E6}",
    ".rb-htitle h3{margin:6px 0 0;font:700 22px/1.15 var(--st-font-display,\"Fraunces\",Georgia,serif);letter-spacing:-.01em;color:var(--st-on-canvas,#EFE7D3)}",
    ".rb-body{padding:12px 16px 16px;background:var(--st-board-elevated,#F8F3E6)}",
    ".rb-meta{margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font:500 12px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A);font-variant-numeric:tabular-nums}",
    ".rb-meta .tap-tag{font-size:12px;padding:4px 10px}",
    ".rb-meta .tap-plain{font-size:12px}",
    ".rb-answer-line{margin:8px 0 2px;font:700 18px/1.28 var(--st-font-display,\"Fraunces\",Georgia,serif);letter-spacing:-.01em;color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-answer{margin:4px 0 0;font:600 14px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums}",
    ".rb-answer:empty{display:none}",
    ".rb-answer.active{color:var(--st-signal-active,#1F7F78)}.rb-answer.warn{color:var(--st-amber-ink,#92400E)}.rb-answer.closed{color:var(--st-signal-closed,#C9573B)}",
    ".rb-live-chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 4px}",
    ".rb-lchip{display:inline-flex;align-items:center;gap:5px;min-height:30px;padding:2px 10px;border-radius:var(--st-radius-control,12px);border:1px solid var(--st-chalk-line,rgba(27,43,39,.14));background:var(--st-board-pill,#EFE6D0);font:500 12px/1.25 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums}",
    ".rb-lchip b{font-weight:700;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-lchip.on{border-color:var(--st-accent-brass,#C9A441);background:rgba(201,164,65,.14)}",
    ".rb-lchip.warn{border-color:var(--st-amber-ink,#92400E);background:var(--st-amber-tint,rgba(146,64,14,.16));color:var(--st-amber-ink,#92400E)}",
    ".rb-lchip.alert{border-color:var(--st-signal-closed,#C9573B);background:rgba(201,87,59,.14);color:var(--st-signal-closed,#C9573B)}",
    ".rb-fresh{margin:4px 0 0;font:400 12px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A);font-variant-numeric:tabular-nums}",
    ".rb-mstrip-wrap{display:grid;gap:8px}",
    ".rb-mstrip-item{display:grid;gap:3px}",
    ".rb-mstrip-note{margin:0;font:400 12px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-mstrip-row{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:center;gap:8px}",
    ".rb-mstrip-row b{font:600 13px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-mstrip-row.now b{color:var(--st-accent-brass-ink,#8A6A12)}",
    ".rb-months-bar{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:2px}",
    ".rb-months-bar span{height:24px;min-width:0;border-radius:3px;display:grid;place-items:center;font:600 12px/1 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A);background:var(--st-board-pill,#EFE6D0);font-variant-numeric:tabular-nums}",
    ".rb-months-bar span.on{background:var(--st-tide,#1F7F78);color:#F8F3E6}",
    ".rb-months-bar span.cur{outline:2px solid var(--st-accent-brass,#C9A441);outline-offset:-1px;font-weight:700}",
    ".rb-play-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:9999px;background:var(--st-board-pill,#EFE6D0);margin:0 0 10px}",
    ".rb-play-tab{min-height:44px;border-radius:9999px;border:0;background:transparent;color:var(--st-chalk-muted,#4E5F5A);font:600 14px/1 var(--st-font-sans,Inter,system-ui,sans-serif);cursor:pointer}",
    ".rb-play-tab[aria-selected=\"true\"]{background:var(--st-board-elevated,#F8F3E6);color:var(--st-chalk-primary,#1B2B27);box-shadow:0 1px 4px rgba(10,26,23,.14)}",
    ".rb-play-text{margin:0;font:400 14px/1.5 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-play-meta{margin:6px 0 0;font:400 12px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-facts-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}",
    ".rb-fact{min-width:0}",
    ".rb-fact b{display:block;font:700 12px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);letter-spacing:.07em;text-transform:uppercase;color:var(--st-chalk-muted,#4E5F5A);margin-bottom:3px}",
    ".rb-fact span{font:500 14px/1.3 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}",
    ".rb-curves{display:grid;gap:10px}",
    ".rb-curve-box{padding:8px 10px;border:1px solid var(--st-chalk-line,rgba(27,43,39,.14));border-radius:var(--st-radius-card,12px);background:var(--st-board-pill,#EFE6D0)}",
    ".rb-curve-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 6px;font:600 12px/1.25 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-curve-head span{font-weight:500;color:var(--st-chalk-muted,#4E5F5A);font-variant-numeric:tabular-nums}",
    ".rb-curve-svg{display:block;width:100%;height:auto}",
    ".rb-curve-empty{margin:0;font:400 12px/1.4 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-cond-rows{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0;font:500 13px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);font-variant-numeric:tabular-nums}",
    ".rb-cond-rows dt{font-weight:600;color:var(--st-chalk-muted,#4E5F5A)}.rb-cond-rows dd{margin:0;color:var(--st-chalk-primary,#1B2B27);text-align:right}",
    ".rb-haz-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}",
    ".rb-haz-list li{padding:4px 0 4px 10px;border-left:2px solid var(--st-signal-closed,#C9573B);font:400 13px/1.4 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-access-note{margin:8px 0 0;padding:8px 10px;border-left:3px solid var(--st-amber-ink,#92400E);border-radius:0 12px 12px 0;background:var(--st-amber-tint,rgba(146,64,14,.14));font:400 14px/1.35 inherit;color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-access-note b{display:block;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--st-amber-ink,#92400E);margin-bottom:2px}",
    ".rb-access-note p{margin:0}",
    ".rb-access-note a{display:inline-flex;align-items:center;min-height:44px;white-space:normal;color:var(--st-signal-active,#1F7F78);font-size:12px;font-weight:650;text-decoration:underline;text-underline-offset:2px}",
    ".rb-access-note .rb-access-src{display:block;margin-top:4px;font-size:12px;color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-acts{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 0}",
    ".rb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 14px;border-radius:9999px;border:1px solid var(--st-chalk-guide,rgba(27,43,39,.26));background:transparent;color:var(--st-chalk-primary,#1B2B27);font:600 14px/1 var(--st-font-sans,Inter,system-ui,sans-serif);text-decoration:none;cursor:pointer;white-space:nowrap}",
    ".rb-btn:hover{background:rgba(201,164,65,.12)}",
    ".rb-btn.on{border-color:var(--st-accent-brass,#C9A441);color:var(--st-accent-brass-ink,#8A6A12)}",
    ".rb-btn.go{background:var(--st-cta-bg,#12362F);border-color:var(--st-cta-bg,#12362F);color:var(--st-cta-ink,#F8F3E6)}",
    ".rb-fb{margin:6px 0 0;font:600 12px/1.3 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-signal-active,#1F7F78);font-variant-numeric:tabular-nums}",
    ".rb-card [data-rb-wp-error]:not(:empty){margin:8px 0;padding:4px 10px;border-inline-start:3px solid var(--rb-gold,#ad8b3b);font-size:14px;line-height:1.45;color:var(--ink,inherit)}",
    ".rb-slot{margin-top:14px;padding-top:14px;border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14))}",
    ".rb-tag{margin:0 0 8px;font:700 12px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted,#4E5F5A);display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".rb-tag span{font-weight:600;letter-spacing:0;text-transform:none;color:var(--st-signal-active,#1F7F78)}",
    ".rb-now{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}",
    ".rb-now li{font:500 14px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums}",
    ".rb-now li.warn{color:var(--st-amber-ink,#92400E)}.rb-now li.active{color:var(--st-signal-active,#1F7F78)}",
    ".rb-now .tap-link{font-size:14px;color:var(--st-signal-active,#1F7F78)}",
    ".rb-card .cx-f a,.rb-card .cx-reach a{display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}",
    ".rb-pills{display:flex;flex-wrap:wrap;gap:6px;margin:0}",
    ".rb-pill{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:9999px;border:1px solid var(--st-chalk-guide,rgba(27,43,39,.26));background:transparent;color:var(--st-chalk-primary,#1B2B27);font:600 13px/1 var(--st-font-sans,Inter,system-ui,sans-serif);text-decoration:none;cursor:pointer}",
    ".rb-pill.now{border-color:var(--st-accent-brass,#C9A441);color:var(--brass,#8A6A12)}",
    ".rb-pill.book{background:var(--st-board-pill,#EFE6D0)}",
    ".rb-pill.static{cursor:default}",
    ".rb-card .rb-kind{max-width:100%;flex-wrap:wrap}",
    "@media(max-width:899px){.card-scroll .rb-card .rb-head-hero .rb-htitle{padding-right:16px}.card-scroll .rb-card .rb-head-hero{min-height:84px}.rb-card[data-recon-brief=hole] .rb-meta{margin-top:0}}",
    ".rb-card .rb-quick{display:grid;grid-template-columns:92px minmax(0,1fr);align-items:center;gap:4px 8px;margin:6px 0 0}",
    ".rb-quick .rb-tag{margin:0;line-height:1.35;overflow-wrap:normal;letter-spacing:.045em}",
    ".rb-quick .rb-pill{max-width:100%;padding:5px 10px;line-height:1.25;text-align:left;overflow-wrap:anywhere;white-space:normal}",
    ".rb-quick .rb-unknown,.rb-station{color:var(--st-chalk-muted,#4E5F5A);font:500 13px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif)}",
    ".rb-station{margin:2px 0 0;overflow-wrap:anywhere}.rb-station .tap-link{background:transparent;border:0;padding:0 2px;text-decoration:underline;text-underline-offset:3px;cursor:pointer;min-width:44px;min-height:44px;max-width:100%;white-space:normal;color:var(--st-signal-active,#1F7F78);font-size:13px}",
    ".rb-card .rb-rig-pick{background:var(--st-cta-bg,#12362F);color:var(--st-cta-ink,#F8F3E6);border-color:transparent}",
    "html[data-theme=\"light\"] .rb-card .rb-rig-pick{border-color:var(--st-signal-active,#1F7F78)}",
    ".rb-card .rb-fish-front{margin-top:6px;padding-top:6px}",
    ".rb-plate{display:block;width:100%;height:auto;margin:0 0 8px;border:1px solid var(--st-chalk-line);border-radius:12px;background:var(--st-board-elevated)}",
    ".rb-plate text{font:600 12px/1 var(--st-font-sans,Inter,system-ui,sans-serif);fill:#EFE7D3;font-variant-numeric:tabular-nums}",
    ".rb-plate .pmuted{fill:#B0BFCF}",
    ".rb-plate .psig{fill:#D9B44A}.rb-plate .pwarn{fill:#F08A6C}",
    "html[data-theme=\"light\"] .rb-plate{background:var(--st-board-pill,#EFE6D0);border-color:rgba(27,43,39,.42)}",
    "html[data-theme=\"light\"] .rb-plate text{fill:#1B2B27}",
    "html[data-theme=\"light\"] .rb-plate .pmuted{fill:#4E5F5A}",
    "html[data-theme=\"light\"] .rb-plate .psig{fill:#8A6A12}",
    "html[data-theme=\"light\"] .rb-plate .pwarn{fill:#92400E}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#F1F5F9\"]{stroke:#1B2B27}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#D9B44A\"]{stroke:#1F7F78}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#F59E0B\"]{stroke:#92400E}",
    "html[data-theme=\"light\"] .rb-plate [fill=\"rgba(217,180,74,.14)\"]{fill:rgba(201,164,65,.18)}",
    ".rb-banner{margin:0 0 8px;padding:8px 12px;border-left:3px solid var(--st-amber-ink,#92400E);background:var(--st-amber-tint,rgba(146,64,14,.14));font:600 14px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-banner.closed{border-left-color:var(--st-signal-closed,#C9573B);background:rgba(201,87,59,.14);color:var(--st-chalk-primary,#1B2B27)}",
    ".rb-banner b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-amber-ink,#92400E);margin-bottom:2px}",
    ".rb-banner.closed b{color:var(--st-signal-closed,#C9573B)}",
    ".rb-links{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}",
    ".rb-link{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:9999px;border:1px solid var(--st-chalk-guide,rgba(27,43,39,.26));color:var(--st-signal-active,#1F7F78);font:600 13px/1 var(--st-font-sans,Inter,system-ui,sans-serif);text-decoration:none}",
    ".rb-link:hover{background:rgba(31,127,120,.1)}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency]{padding:10px 12px;font-size:16px;line-height:1.4;overflow-wrap:anywhere;background:#FEF3C7;color:#1B2B27;border-left:3px solid #92400E}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency] b{font-size:16px;line-height:1.3;color:#78350F}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency] a.rb-link{display:inline-flex;align-items:center;max-width:100%;box-sizing:border-box;min-height:44px;min-width:44px;padding:10px 12px;margin-top:6px;font-size:16px;line-height:1.35;font-weight:700;white-space:normal;overflow-wrap:anywhere;text-decoration:underline;text-underline-offset:2px;border-radius:10px;border-color:#92400E;background:#FFFBEB;color:#78350F}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency] a.rb-link:focus-visible{outline:2px solid var(--st-focus-ring,#125145);outline-offset:2px;box-shadow:var(--st-focus-halo,none)}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency]{background:#312E26;color:#F8FAFC;border-left-color:#D9B44A}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency] b{color:#FDE68A}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner[data-rb-emergency] a.rb-link{background:#231F18;border-color:#D9B44A;color:#FDE68A}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency]{background:#FEE2E2;border-left-color:#991B1B;color:#1B2B27}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency] b{color:#991B1B}",
    "html:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency] a.rb-link{background:#FFF5F5;border-color:#991B1B;color:#7F1D1D}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency]{background:#3B1D1D;border-left-color:#F87171;color:#F8FAFC}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency] b{color:#FECACA}",
    "html[data-theme=\"dark\"]:not([data-st-recon-a=\"1\"]) .rb-banner.closed[data-rb-emergency] a.rb-link{background:#2A1212;border-color:#F87171;color:#FECACA}",
    ".rb-fold{margin:6px 0 0}",
    ".rb-fold>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:44px;cursor:pointer;font:600 14px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14))}",
    ".rb-fold>summary::-webkit-details-marker{display:none}",
    ".rb-fold:first-child>summary{border-top:0}",
    ".rb-fold>summary::after{content:'▾';font-size:14px;color:var(--st-chalk-muted,#4E5F5A);margin-left:8px;transition:transform .15s}",
    ".rb-fold[open]>summary::after{transform:rotate(180deg)}",
    ".rb-list{list-style:none;margin:4px 0 8px;padding:0;display:flex;flex-direction:column;gap:6px}",
    ".rb-list li{font:400 14px/1.4 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums}",
    ".rb-list b{color:var(--st-chalk-primary,#1B2B27);font-weight:650}",
    ".rb-list small{color:var(--st-chalk-muted,#4E5F5A);font-size:12px}",
    ".rb-list a{color:var(--st-signal-active,#1F7F78);padding:14px 0;margin:-14px 0;display:inline-block}",
    ".rb-photo{margin:6px 0 8px}",
    ".rb-photo img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:12px;background:var(--st-board-bg)}",
    ".rb-photo figcaption{margin-top:6px;font:400 12px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-photo figcaption a{color:var(--st-signal-active,#1F7F78)}",
    ".rb-creel{margin:0;font:500 14px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,#1B2B27);font-variant-numeric:tabular-nums}",
    ".rb-beach-checks{font:500 14px/1.45 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-ink-chalk,#1B2B27)}",
    ".rb-beach-checks p{margin:0;padding:8px 0;border-top:1px solid var(--st-divider-passive,rgba(27,43,39,.14))}",
    ".rb-beach-checks a{color:var(--st-signal-active,#1F7F78);font-weight:700;text-decoration:underline}",
    ".rb-safe{margin:14px 0 0;padding-top:10px;border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14));font:400 12px/1.4 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-muted,#4E5F5A)}",
    ".rb-safe a{color:var(--st-signal-active,#1F7F78);padding:14px 0;margin:-14px 0;display:inline-block}",
    ".rb-play{display:flex;flex-direction:column;gap:8px;margin:4px 0 8px}",
    ".rb-play div{padding:8px 0 0;border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14));font:400 14px/1.4 var(--st-font-sans,Inter,system-ui,sans-serif)}",
    ".rb-play div:first-child{border-top:0;padding-top:0}",
    ".rb-play b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-chalk-muted,#4E5F5A);margin-bottom:2px}",
    ".rb-play div.now b{color:var(--st-signal-active,#1F7F78)}"
  ].join("\n");
  var stEl = document.createElement("style");
  stEl.id = "recon-css";
  stEl.textContent = css;
  if (document.head && document.head.appendChild) document.head.appendChild(stEl);

  // ---- Schematic SVG plates ----
  function depthPlateSVG(opts) {
    if (!opts) return "";
    var W = 320, H = 104;
    if (opts.mode === "band" && opts.band && opts.band.length === 2) {
      var lo = +opts.band[0], hi = +opts.band[1], maxD = Math.max(hi + 40, 120);
      var yOf = function (ft) { return 24 + Math.min(ft, maxD) / maxD * 64; };
      var y0 = yOf(lo), y1 = yOf(hi);
      var profile = opts.structure === "bank" || opts.structure === "ridge"
        ? "M16 88 L90 50 L190 46 L296 88"
        : opts.structure === "shelf" || opts.structure === "gravel_bar"
          ? "M16 32 L130 38 L200 76 L296 88"
          : "M16 30 L96 36 L176 78 L296 90";
      return '<svg class="rb-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Depth cross-section ' + esc(lo + " to " + hi + " feet MLLW") + '">' +
        '<line x1="16" x2="304" y1="24" y2="24" stroke="#F1F5F9" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="16" y="16" class="pmuted">0 ft MLLW</text>' +
        '<text x="304" y="16" text-anchor="end" class="psig">' + esc(lo + "–" + hi + " ft band") + "</text>" +
        '<rect x="16" y="' + y0.toFixed(1) + '" width="288" height="' + Math.max(8, y1 - y0).toFixed(1) + '" fill="rgba(217,180,74,.14)" stroke="#D9B44A" stroke-width="1" stroke-dasharray="3 3"/>' +
        '<path d="' + profile + '" fill="none" stroke="#F1F5F9" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<text x="304" y="98" text-anchor="end" class="pmuted">Schematic · ' + esc(opts.label || "Depth profile") + "</text></svg>";
    }
    if (opts.mode === "ramp" && typeof opts.limitFt === "number") {
      var lim = opts.limitFt, cur = typeof opts.tideFt === "number" ? opts.tideFt : null;
      var loR = Math.min(-4, lim - 3, cur != null ? cur - 2 : 0), hiR = Math.max(12, lim + 4, cur != null ? cur + 2 : 12);
      var yr = function (ft) { return 86 - (ft - loR) / (hiR - loR) * 64; };
      var yLim = yr(lim), yCur = cur != null ? yr(cur) : null, warn = cur != null && cur < lim;
      var sig = warn ? "#F59E0B" : "#D9B44A", sigCls = warn ? "pwarn" : "psig";
      var stLab = opts.station ? opts.station + " " : "";
      return '<svg class="rb-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Schematic ramp low-tide limit ' + esc(lim.toFixed(1) + " feet MLLW") + '">' +
        '<path d="M16 26 L190 82 L304 88" fill="none" stroke="#F1F5F9" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<line x1="16" x2="304" y1="' + yLim.toFixed(1) + '" y2="' + yLim.toFixed(1) + '" stroke="' + sig + '" stroke-width="1" stroke-dasharray="4 3"/>' +
        '<text x="16" y="' + Math.max(16, yLim - 5).toFixed(1) + '" class="' + sigCls + '">Limit ' + esc((lim > 0 ? "+" : "") + lim.toFixed(1) + " ft") + "</text>" +
        (yCur != null ? '<line x1="16" x2="304" y1="' + yCur.toFixed(1) + '" y2="' + yCur.toFixed(1) + '" stroke="#D9B44A" stroke-width="1.5"/>' +
          '<text x="304" y="' + Math.max(16, yCur - 5).toFixed(1) + '" text-anchor="end" class="psig">' + esc(stLab + (cur > 0 ? "+" : "") + cur.toFixed(1) + " ft") + "</text>" : "") +
        '<text x="304" y="98" text-anchor="end" class="pmuted">Schematic ramp · MLLW</text></svg>';
    }
    if (opts.mode === "lake" && typeof opts.maxDepthFt === "number") {
      var md = Math.round(opts.maxDepthFt);
      return '<svg class="rb-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Lake depth contour plate, max depth ' + esc(md + " feet") + '">' +
        '<line x1="16" x2="304" y1="24" y2="24" stroke="#D9B44A" stroke-width="1.5"/>' +
        '<path d="M24 24 Q90 86 160 88 Q230 86 296 24" fill="none" stroke="#F1F5F9" stroke-width="1.5"/>' +
        '<line x1="160" x2="160" y1="24" y2="88" stroke="#F1F5F9" stroke-width="1" stroke-dasharray="3 3"/>' +
        '<text x="16" y="16" class="pmuted">Surface</text>' +
        '<text x="304" y="16" text-anchor="end" class="psig">Max ' + esc(md + " ft") + "</text>" +
        '<text x="304" y="98" text-anchor="end" class="pmuted">' + esc(opts.label || "Lake basin") + "</text></svg>";
    }
    return "";
  }

  // ---- Strict freshwater guard ----
  function isInland(kind, spec) {
    if (/^(lake|river|pond|reservoir|freshwater)$/i.test(String(kind || ""))) return true;
    if (spec && typeof spec === "object") {
      var wt = String(spec.water_type || spec.waterType || "");
      if (/^(lake|river|pond|reservoir|freshwater)$/i.test(wt)) return true;
      if (spec.is_marine === false) return true;
    }
    return false;
  }
  function saltRow(line) {
    return /\b(MLLW|tides?|tidal|slack|ebb|flood current|current vectors?|marine area|MA\s*\d+)\b/i.test(line || "");
  }

  // ---- SalishDepth target band hooks (feature-detected safely) ----
  function syncDepthBand(spec) {
    var D = window.SalishDepth;
    if (!D) return;
    var band = spec && !isInland(spec.kind, spec)
      ? ((spec.recon && spec.recon.band) || spec.depthBand || spec.prime_depth_band_ft_mllw || null)
      : null;
    if (Array.isArray(band) && band.length === 2 && isFinite(+band[0]) && isFinite(+band[1])) {
      if (typeof D.setTargetBand === "function") D.setTargetBand([+band[0], +band[1]]);
    } else if (typeof D.clearTargetBand === "function") {
      D.clearTargetBand();
    }
  }
  function clearDepthBand() {
    var D = window.SalishDepth;
    if (D && typeof D.clearTargetBand === "function") D.clearTargetBand();
  }

  // ---- Shared helpers for WDFW links, formatting, provenance ----
  function wdfwLinksFor(area, kind, extra, spec) {
    var out = [], seen = {};
    function push(label, url) {
      var u = safeURL(url);
      if (!u || seen[u]) return;
      seen[u] = 1;
      out.push({ label: label, url: u });
    }
    var maRuleUrl = area && window.SalishTap && window.SalishTap.wdfwRuleUrl ? (window.SalishTap.wdfwRuleUrl(area) || WDFW_REGS) : WDFW_REGS;
    if (area) push("WDFW MA " + area + " rules", maRuleUrl);
    else push("WDFW rules", WDFW_REGS);
    push("Emergency rules", WDFW_EMERG);
    if (isInland(kind, spec)) push("WA DOH fish advisories", DOH_FISH);
    if (kind === "beach") push("WA DOH shellfish", DOH_SHELL);
    if (kind === "launch" || kind === "pier") push("WDFW access", WDFW_ACCESS);
    (extra || []).forEach(function (l) {
      if (l && l.label && l.url && /wdfw\.wa\.gov|doh\.wa\.gov|ecology\.wa\.gov|dfo-mpo\.gc\.ca/i.test(l.url)) {
        push(l.label, l.url);
      }
    });
    return out.slice(0, 4);
  }
  function hasUnverifiedDateContext() {
    if (window.SalishPlan && typeof window.SalishPlan.get === "function") {
      var p = window.SalishPlan.get();
      if (p && p.dateStatus === "unverified") return true;
    }
    if (window.SalishIntent && typeof window.SalishIntent.read === "function") {
      var ir = window.SalishIntent.read();
      if (ir && ir.plan && ir.plan.dateStatus === "unverified") return true;
    }
    try {
      var search = typeof location !== "undefined" && location && typeof location.search === "string" ? location.search : "";
      if (!search) return false;
      if (window.SalishMapIntent && typeof window.SalishMapIntent.parseDateQuery === "function") {
        return window.SalishMapIntent.parseDateQuery(search).state === "unverified";
      }
      var q = new URLSearchParams(search);
      if (q.getAll("date_status").some(function (v) { return typeof v === "string" && v.trim().toLowerCase() === "unverified"; })) return true;
      var allDates = q.getAll("date");
      if (allDates.length > 1) return true;
      if (allDates.length === 1) {
        var raw = allDates[0];
        if (!/^20\d\d-\d\d-\d\d$/.test(raw)) return true;
        var d = new Date(raw + "T12:00:00Z");
        if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== raw) return true;
        var allMonths = q.getAll("month");
        if (allMonths.length > 1) return true;
        if (allMonths.length === 1 && allMonths[0] !== "") {
          var expected = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"][Number(raw.slice(5, 7)) - 1];
          if (String(allMonths[0] || "").trim().toLowerCase() !== expected) return true;
        }
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function normalizedAreaCode(spec) {
    if (!spec || typeof spec !== "object") return "";
    var raw = spec.marineArea || spec.marine_area || spec.marine_area_code || "";
    if (!raw) {
      var u = String(spec.sub_area_id || spec.subArea || spec.unit || spec.unit_id || "").trim().toLowerCase();
      var m = /^ma:((?:2|8)-[12]|1[0-3]|[1-9])(?:\/|$)/.exec(u);
      if (m) raw = m[1];
    }
    return String(raw || "").trim().toLowerCase().replace(/^ma:/, "").replace(/^(?:marine\s+area|ma)\s*#?\s*/i, "");
  }

  // These are generic habitat illustrations. Keep the actual mapped outline
  // separate so a chart boundary can never be composited over a painting.
  // Water and authoritative area come before access: Puget Sound (MA 8-1..13)
  // stays in Puget Sound salt regardless of Boat/Shore access.
  function readingFor(spec) {
    var kind = (spec && spec.kind) || "place";
    if (isInland(kind, spec)) {
      var river = [kind, spec && spec.waterType, spec && spec.water_type].some(function (t) { return /^river$/i.test(t); });
      return river
        ? { art: "seam", chapter: "rivers", baseChapter: "rivers", title: "Reading river seams" }
        : { art: "lake", chapter: "lakes", baseChapter: "lakes", title: "A lake in layers" };
    }
    // Pacific coast and the Strait (MA 1..7) plus Canadian banks (no WA MA code).
    var area = normalizedAreaCode(spec);
    var coast = /^(?:1|2(?:-[12])?|3|4|5|6|7)$/.test(area) || canadianBank(spec);
    var art = kind === "pier" ? "pier" : kind === "beach" ? "tide" :
      kind === "launch" ? "charter" : coast ? "offshore" : "charter";
    if (coast) return { art: art, chapter: "coast", baseChapter: "coast", title: "Coast & Strait" };
    return { art: art, chapter: "salt", baseChapter: "salt", title: "Puget Sound salt" };
  }

  function canadianBank(spec) {
    if (!spec || typeof spec !== "object") return false;
    if (String(spec.country || "").toUpperCase() === "CA") return true;
    if (/^(?:hole:)?(?:constance-bank|swiftsure-bank)$/.test(spec.id || "")) return true;
    var groups = [spec.rules_links, spec.when && spec.when.links, spec.sources];
    for (var i = 0; i < groups.length; i++) {
      var list = groups[i];
      if (!Array.isArray(list)) continue;
      for (var j = 0; j < list.length; j++) {
        var l = list[j];
        if (l && /^https:\/\/(?:[a-z0-9-]+\.)*dfo-mpo\.gc\.ca\//i.test(String(l.url || l.href || ""))) return true;
      }
    }
    return false;
  }

  // These public records contain DFO links. Surface their source and any
  // closure note up front, before a typical depth or seasonal pattern.
  function bankNotice(spec) {
    if (!canadianBank(spec)) return "";
    var links = (spec.when && spec.when.links || []).concat(spec.rules_links || [], spec.sources || []);
    var dfo = links.find(function (l) {
      return l && /^https:\/\/(?:[a-z0-9-]+\.)*dfo-mpo\.gc\.ca\//i.test(l.url || l.href || "");
    });
    var dfoUrl = dfo ? (dfo.url || dfo.href || "") : "";
    var closed = /\bclosed\b/i.test(spec.summary || "");
    return '<div class="rb-banner' + (closed ? " closed" : "") + '" role="note"><b>Canadian waters</b>' +
      (closed ? esc(spec.summary) + " " : "") +
      (dfoUrl ? '<a class="rb-link" href="' + esc(dfoUrl) + '" target="_blank" rel="noopener noreferrer">Check DFO notices ↗</a>' : "Check DFO notices.") +
      "</div>";
  }

  function renderHeading(spec, label, reading, numbered) {
    var kind = spec.kind || "place";
    var area = !isInland(kind, spec) && spec.marineArea ? " · MA " + spec.marineArea : "";
    if (canadianBank(spec)) area = " · Canada";
    return '<div class="rb-head-hero"' + (numbered ? ' data-slot="header" data-slot-num="1"' : "") +
      ' data-rb-art="' + reading.art + '">' +
      '<img class="rb-art" alt="" src="./assets/field/' + reading.art + '.webp" width="832" height="466" decoding="async">' +
      '<div class="shade"></div><button type="button" class="x" aria-label="Close">×</button>' +
      '<div class="rb-htitle"><span class="rb-kind ' + esc(kind) + '">' + esc(label + area) + "</span>" +
      "<h3>" + esc(spec.name) + "</h3></div></div>";
  }

  function readingLink(reading) {
    var dest = "./read.html?from_map=1#ch-" + reading.chapter;
    var href = window.SalishPlan && window.SalishPlan.url ? window.SalishPlan.url(dest) || dest : dest;
    return '<a class="rb-reading" data-rb-base-chapter="' + esc(reading.baseChapter || reading.chapter) + '" data-rb-chapter="' + reading.chapter + '" href="' + esc(href) + '">' +
      '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14"/></svg>' +
      '<span>Field Book</span><strong>' + esc(reading.title) + '</strong><span aria-hidden="true">→</span></a>';
  }

  function renderFold(title, bodyHtml, open, extraAttr) {
    if (!bodyHtml) return "";
    return '<details class="rb-fold"' + (extraAttr ? " " + extraAttr : "") + (open ? " open" : "") + "><summary>" + esc(title) + "</summary>" + bodyHtml + "</details>";
  }
  function markHandledTag(html) {
    return String(html || "").replace("<button ", '<button data-tap-handled="1" ');
  }
  function shortMetaRest(rest) {
    return String(rest || "").split(/\s*·\s*/).filter(function (p) {
      p = String(p || "").trim();
      if (!p) return false;
      if (p.length > 42 && !/^Listed jurisdiction:/i.test(p)) return false;
      if (/jointly owned|managing entity/i.test(p)) return false;
      return true;
    }).join(" · ");
  }
  function renderMetaHTML(spec) {
    var meta = spec.meta || "";
    var area = spec.marineArea ? String(spec.marineArea) : "";
    if (!meta && !area) return "";
    if (area && window.SalishTap && window.SalishTap.placeTagHTML) {
      var maRe = new RegExp("^MA\\s+" + area.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&") + "(?:\\s*·\\s*)?", "i");
      var rest = meta.replace(maRe, "").trim();
      var tagHtml = '<span data-rb-ma="' + esc(area) + '">' + markHandledTag(window.SalishTap.placeTagHTML("MA " + area, { marine_area: area })) + "</span>";
      rest = shortMetaRest(rest);
      return tagHtml + (rest ? "<span>· " + esc(rest) + "</span>" : "");
    }
    return esc(shortMetaRest(meta));
  }
  function firstTimerAnswer(spec) {
    var a = String(spec.answer || "").trim();
    if (!a || /^loading the tide/i.test(a) || /^no current prediction/i.test(a)) return "";
    var area = spec.marineArea ? String(spec.marineArea) : "";
    if (area) {
      var ma = area.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
      a = a.replace(new RegExp("\\s*·\\s*MA\\s+" + ma, "ig"), "");
      a = a.replace(new RegExp("^MA\\s+" + ma + "\\s*·\\s*", "ig"), "");
    }
    a = a.replace(/\s*·\s*check WDFW\s*$/i, "");
    if (/^shore access$/i.test(a) && spec.kind === "beach") return "";
    var meta = String(spec.meta || "");
    if (/^\d+ lanes? launch$/i.test(a) && meta.toLowerCase().indexOf(a.replace(/ launch$/i, "").toLowerCase()) >= 0) return "";
    if (/^hand-carry launch$/i.test(a) && /hand-carry/i.test(meta)) return "";
    if (/^boat launch$/i.test(a) && /boat launch/i.test(meta)) return "";
    var nowTxt = (spec.nowLines || []).map(function (ln) {
      return typeof ln === "string" ? ln : (ln && ln.text) || "";
    }).join(" ");
    if (/^Tide · /i.test(a) && /Tide · /i.test(nowTxt)) {
      if (/below/i.test(a)) a = "Below the launch tide limit";
      else if (/above/i.test(a)) a = "Above the launch tide limit";
    }
    a = a.replace(/\s{2,}/g, " ").replace(/\s+·\s+$/g, "").trim();
    return a;
  }
  function speciesIdFromLabel(label) {
    var id = String(label || "").toLowerCase().replace(/[^a-z]+/g, "");
    return /^(chinook|coho|pink|chum|sockeye|halibut|lingcod)$/.test(id) ? id : "";
  }
  function renderNowItem(ln) {
    var txt = typeof ln === "string" ? ln : (ln && ln.text) || "";
    var cls = typeof ln === "object" && ln && ln.tone ? ' class="' + esc(ln.tone) + '"' : "";
    return "<li" + cls + ">" + esc(txt) + "</li>";
  }
  function sourceTag(s) {
    var u = String((s && (s.url || s.href)) || "").toLowerCase();
    var k = String((s && s.kind) || "").toLowerCase();
    var m = /^https?:\/\/([^/]+)/.exec(u), host = m ? m[1].replace(/^www\./, "") : "";
    if (host === "wdfw.wa.gov" || host.endsWith(".wdfw.wa.gov")) return "WDFW";
    if (host === "wdfw.medium.com") return "WDFW blog";
    if (host === "data.wa.gov") return "WA Open Data";
    if (host === "weather.gov" || host.endsWith(".weather.gov")) return "NWS";
    if (host === "noaa.gov" || host.endsWith(".noaa.gov")) return "NOAA";
    if (host === "usgs.gov" || host.endsWith(".usgs.gov")) return "USGS";
    if (host === "doh.wa.gov" || host.endsWith(".doh.wa.gov") || (host === "fortress.wa.gov" && u.indexOf("/doh/") >= 0)) return "WA DOH";
    if (host === "uscg.mil" || host.endsWith(".uscg.mil")) return "USCG";
    if (host === "parks.wa.gov" || host.endsWith(".parks.wa.gov")) return "WA Parks";
    if (host === "dnr.wa.gov" || host === "ecology.wa.gov" || host === "app.leg.wa.gov") return "WA State";
    if (host === "dfw.state.or.us" || host === "myodfw.com") return "ODFW";
    if (host === "dfo-mpo.gc.ca" || host.endsWith(".dfo-mpo.gc.ca")) return "DFO";
    if (host === "fws.gov" || host.endsWith(".fws.gov")) return "USFWS";
    if (host === "nps.gov" || host.endsWith(".nps.gov")) return "NPS";
    if (host === "eregulations.com") return "WA Pamphlet";
    if (host.endsWith(".edu")) return "University";
    if (host === "nwifc.org" || host === "elwha.org" || host === "quinaultindiannation.com" || /tribe|tribal|indiannation|-nsn\.gov/.test(host)) return "Tribal";
    if (host.endsWith(".gov") || host.endsWith(".gc.ca")) return "Agency";
    if (k === "forum") return "Forum";
    if (k === "guide") return "Guide";
    return "Article";
  }
  function appendSource(cardEl, title, url, kind) {
    var u = safeURL(url);
    if (!cardEl || !title) return;
    var sec = cardEl.querySelector('[data-slot="sources"]');
    if (!sec) return;
    var ul = sec.querySelector("[data-rb-src-list]");
    var sum = sec.querySelector("details > summary");
    if (!ul || !sum) return;
    if (u && ul.querySelector('a[href="' + u.replace(/"/g, '\\"') + '"]')) return;
    var li = document.createElement("li");
    if (u) {
      var a = document.createElement("a");
      a.href = u;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = title;
      li.appendChild(a);
    } else {
      li.textContent = title;
    }
    var tag = sourceTag({ url: u, kind: kind });
    if (tag) {
      li.appendChild(document.createTextNode(" "));
      var sm = document.createElement("small");
      sm.textContent = "(" + tag + ")";
      li.appendChild(sm);
    }
    ul.appendChild(li);
    sum.textContent = "Sources (" + ul.children.length + ")";
    sec.hidden = false;
  }
  function renderList(items) {
    if (!items || !items.length) return "";
    return '<ul class="rb-list">' + items.map(function (it) {
      if (typeof it === "string") return "<li>" + esc(it) + "</li>";
      return "<li>" + (it.k ? "<b>" + esc(it.k) + ":</b> " : "") + esc(it.v || it.text || "") + "</li>";
    }).join("") + "</ul>";
  }

  // ---- Local NOAA current prediction validation (strict <= 5 nm, non-cached) ----
  function validLocalStation(st) {
    if (!st || !st.id || !(st.spot || st.name)) return null;
    if (st.note || !Number.isFinite(st.distance_nm) || st.distance_nm < 0 || st.distance_nm > 5) return null;
    var pred = window.SalishPredictions;
    var feed = pred && pred.currents && pred.currents[st.id];
    if (!feed || feed.status !== "ok" || !Array.isArray(feed.events) || !feed.events.length ||
        pred.__fromCache || !window.SalishCurrentState) return null;
    var now = nowMs();
    var state;
    try { state = window.SalishCurrentState(st.id, now); } catch (e) { return null; }
    var event = state && (state.activeFishing || state.nextSlack);
    if (!event || state.unknown || !/^(flood|ebb|slack)$/.test(state.phase) || event.type !== "slack" ||
        !/(Z|[+-]00:00)$/i.test(event.time_utc || "")) return null;
    var t = Date.parse(event.time_utc);
    var span = window.SalishSlack && window.SalishSlack.fishingWindow(event);
    if (!(t > now || (span && now >= span[0] && now <= span[1])) || !feed.events.some(function (e) {
      return e && e.type === "slack" && e.time_utc === event.time_utc;
    })) return null;
    return { feed: feed, state: state, event: event, slackMs: t, fishing: span, now: now, pred: pred };
  }
  function slackAnswer(st) {
    var v = validLocalStation(st);
    if (!v) return null;
    var date = function (ms) {
      return new Date(ms).toLocaleDateString("en-US", {
        timeZone: "America/Los_Angeles", month: "short", day: "numeric"
      });
    };
    var day = date(v.slackMs) === date(v.now) ? "" : date(v.slackMs) + " · ";
    var answer = (v.slackMs > v.now ? "Next slack current" : "Slack current") + " · " + day + ptTime(v.slackMs) + " PT · prediction";
    if (!v.fishing) return answer;
    var a = v.fishing[0], b = v.fishing[1];
    var cross = date(a) !== date(b);
    var start = (cross || date(a) !== date(v.now) ? date(a) + " " : "") + ptTime(a);
    var end = (cross ? date(b) + " " : "") + ptTime(b);
    return answer + " · Slack fishing window " + start + "–" + end + " PT (planning only)";
  }
  function isCardContainerOpen(cardEl, expectedOpenSeq) {
    if (!cardEl || cardEl.hidden || cardEl.isConnected === false) return false;
    var state = typeof cardEl.getAttribute === "function" ? cardEl.getAttribute("data-card-state") : null;
    if (state != null && state !== "") {
      if (state !== "opening" && state !== "open") return false;
      if (expectedOpenSeq) {
        var curSeq = cardEl.getAttribute("data-card-open-seq");
        if (curSeq !== expectedOpenSeq) return false;
      }
      return true;
    }
    if (cardEl.id !== "card") return true;
    if (cardEl.classList && typeof cardEl.classList.contains === "function") {
      if (cardEl.classList.contains("open")) return true;
      var docBody = typeof document !== "undefined" && document ? document.body : null;
      if (docBody && docBody.classList && typeof docBody.classList.contains === "function" && docBody.classList.contains("card-open")) {
        return true;
      }
      return false;
    }
    return true;
  }
  function refreshCurrent(cardEl) {
    if (!isCardContainerOpen(cardEl)) return;
    var root = cardEl && cardEl.querySelector('[data-recon-brief="hole"]');
    if (!root) return;
    if (typeof root.getAttribute === "function" && root.getAttribute("data-rb-water") === "fresh") return;
    var line = root.querySelector("[data-rb-answer]");
    if (!line) return;
    var prediction = slackAnswer(root._rbCurrentStation);
    var next = prediction || SLACK_UNKNOWN;
    if (line.textContent !== next) line.textContent = next;
    var spec = root._rbSpot;
    if (spec) {
      var t = nowMs(), current = validLocalStation(spec.currentStation);
      var tide = tideFor(spec, t);
      var answer = root.querySelector(".rb-answer-line");
      if (answer) answer.textContent = holeAnswerLine(spec);
      var months = root.querySelector('[data-slot="months"]');
      if (months) months.innerHTML = monthContent(spec, t);
      var slack = root.querySelector("[data-rb-slack-chip]");
      if (slack) {
        slack.classList.toggle("on", !!current);
        slack.innerHTML = "<b>Slack</b> " + (current ? esc(ptTime(current.slackMs)) : "—");
      }
      var height = root.querySelector("[data-rb-tide-chip]");
      if (height) height.innerHTML = "<b>Tide</b> " + tideLabel(tide);
      var note = root.querySelector("[data-rb-prediction]");
      if (note) note.textContent = predictionNote(current, tide);
      var row = root.querySelector("[data-rb-cond-tide]");
      if (row) row.textContent = tideDetails(tide);
      var chart = root.querySelector("[data-rb-curves]");
      if (chart) chart.innerHTML = buildCurvesHTML(spec, current, tide, t);
      var dateEl = root.querySelector("[data-rb-a-date]");
      if (dateEl) dateEl.textContent = ptDayLine(t);
    }
    var host = root.querySelector("[data-rb-station]");
    if (!host) return;
    var button = host.querySelector("[data-tap-station]");
    if (!prediction) {
      if (button) host.textContent = "";
    } else if (!button || button.getAttribute("data-tap-station") !== String(root._rbCurrentStation.id)) {
      host.innerHTML = stationLine(root._rbCurrentStation);
    }
  }
  function stationLine(st) {
    if (!st || !st.id || !(st.spot || st.name)) return "";
    var name = st.spot || st.name;
    var dist = Number.isFinite(st.distance_nm) && st.distance_nm >= 0.05 ? " · " + st.distance_nm.toFixed(1) + " nm away" : "";
    return '<p class="rb-station">NOAA · <button type="button" class="tap-link" data-tap-station="' +
      esc(st.id) + '" aria-label="Open NOAA current station ' + esc(name) + '">' + esc(name) + "</button>" + dist + "</p>";
  }
  function rigButton(id, primary) {
    var label = id.replace(/-/g, " ").replace(/^./, function (c) { return c.toUpperCase(); });
    return '<button type="button" class="rb-pill' + (primary ? " rb-rig-pick" : "") + '" data-rb-rig="' +
      esc(id) + '" aria-label="Open rig ' + esc(label) + '">' + esc(label) + "</button>";
  }

  // ---- Hole Card 12-slot helpers ----
  function holeAnswerLine(spec) {
    var parts = [];
    var band = (spec.recon && spec.recon.band) || spec.depthBand || spec.prime_depth_band_ft_mllw || null;
    if (Array.isArray(band) && band.length === 2 && isFinite(+band[0]) && isFinite(+band[1])) {
      parts.push("Fish " + (+band[0]) + "–" + (+band[1]) + " ft");
    }
    var phase = String(spec.primeTidePhase || "").toLowerCase();
    if (phase === "flood") parts.push("best on the flood");
    else if (phase === "ebb") parts.push("best on the ebb");
    else if (phase === "slack") parts.push("best near slack");
    else if (phase === "either") parts.push("either tide");
    var cal = Array.isArray(spec.speciesCalendar) ? spec.speciesCalendar : [];
    var cur = ptMonthYear(nowMs());
    var inCal = cal.filter(function (c) {
      var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
      return Array.isArray(c.months) && c.months.indexOf(cur.m) >= 0 && !(odd && cur.y % 2 === 0);
    }).map(function (c) { return String(c.species || "").replace(/^./, function (ch) { return ch.toUpperCase(); }); });
    var line = parts.length ? parts.join(", ") + "." : (spec.summary ? String(spec.summary).split(/\.\s+/)[0] + "." : "");
    if (inCal.length) line += " Typical: " + inCal.slice(0, 2).join(" & ") + ".";
    // Keep <= 16 words
    var words = line.trim().split(/\s+/).filter(Boolean);
    return words.length > 16 ? words.slice(0, 16).join(" ") : words.join(" ");
  }

  function tideFor(spec, t) {
    var lat = +spec.lat, lon = +spec.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || String(spec.marineArea) === "12") return null;
    var pred = window.SalishPredictions;
    if (!pred || pred.__fromCache || !pred.tides || typeof pred.tides !== "object") return null;
    // Respect the map's station, distance, freshness and coverage checks.
    // A subordinate station can supply a turn time without a height series.
    var T = window.SalishTide;
    if (T && T.at) {
      var local = T.at(lat, lon, { marineArea: spec.marineArea, maxNm: 15, timeMs: t });
      if (!local || !local.st || local.unknown) return null;
      var sample = Number.isFinite(local.h) ? sampleSeriesAt(local.st.series_ft, t) : null;
      if (sample) sample.value = local.h;
      return { id: local.id, st: local.st, name: local.name, sample: sample,
        turn: local.next && T.turn ? T.turn(local, true) : "", asOf: local.stale ? local.asOf : "" };
    }
    // Older fixtures and standalone embeds use the basic series shape.
    var best = null, bestD = Infinity;
    Object.keys(pred.tides).forEach(function (id) {
      var st = pred.tides[id];
      if (!st || st.status !== "ok" || !Array.isArray(st.series) || !st.series.length) return;
      if (!Number.isFinite(st.lat) || !Number.isFinite(st.lon)) return;
      var d = Math.hypot(st.lat - lat, (st.lon - lon) * Math.cos(lat * Math.PI / 180)) * 60;
      if (d < bestD) { bestD = d; best = { id: id, st: st }; }
    });
    if (!best || bestD > 15) return null;
    best.name = best.st.station_name || best.st.name || best.id;
    best.sample = sampleSeriesAt(best.st.series, t);
    return best.sample ? best : null;
  }

  function tideLabel(tide) {
    return tide && tide.sample ? tide.sample.value.toFixed(1) + " ft" : "—";
  }
  function tideDetails(tide) {
    if (tide && tide.sample) return tideLabel(tide) + " · " + (tide.sample.rising ? "rising" : "falling");
    return tide && tide.turn || "Unavailable";
  }
  function predictionNote(current, tide) {
    var parts = [];
    var clock = window.SalishTime, day = clock && clock.planningDay && clock.planningDay();
    if (day) parts.push("Trip day " + day);
    if (day || isScrubbed()) {
      var t = nowMs();
      parts.push((isScrubbed() ? "Selected time " : "Viewing now ") +
        new Date(t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" }) +
        ", " + ptTime(t) + " PT");
    }
    if (isOffline()) parts.push("Offline · check saved data");
    if (tide) parts.push("NOAA tide at " + tide.name + (tide.turn ? " · " + tide.turn : "") +
      (tide.asOf ? " · saved " + tide.asOf : ""));
    if (!current && !tide) parts.push("NOAA prediction unavailable");
    if (current && current.pred.generated_utc) parts.push("NOAA prediction · " + ptTime(Date.parse(current.pred.generated_utc)));
    return parts.join(" · ");
  }

  function sampleSeriesAt(series, targetMs) {
    if (!Array.isArray(series) || !series.length) return null;
    var pts = [];
    for (var i = 0; i < series.length; i++) {
      var row = series[i];
      var t = Date.parse(Array.isArray(row) ? row[0] : (row && (row.time_utc || row.t)));
      var v = Array.isArray(row) ? row[1] : (row && (row.v != null ? row.v : (row.ft != null ? row.ft : row.kt)));
      if (!Number.isFinite(t) || !Number.isFinite(v)) return null;
      pts.push([t, v]);
    }
    if (!pts.length) return null;
    pts.sort(function (a, b) { return a[0] - b[0]; });
    if (targetMs < pts[0][0] || targetMs > pts[pts.length - 1][0]) return null;
    for (var j = 1; j < pts.length; j++) {
      if (targetMs <= pts[j][0]) {
        var frac = pts[j][0] === pts[j - 1][0] ? 0 : (targetMs - pts[j - 1][0]) / (pts[j][0] - pts[j - 1][0]);
        var val = pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * frac;
        var prev = pts[j - 1][1];
        return { value: val, rising: pts[j][1] >= prev, pts: pts };
      }
    }
    return { value: pts[pts.length - 1][1], rising: false, pts: pts };
  }

  function curveSVG(opts) {
    var pts = opts.pts;
    if (!pts || pts.length < 2) return "";
    var W = 310, H = 104, PL = 38, PR = 8, PT = 14, PB = 24;
    var tMin = pts[0][0], tMax = pts[pts.length - 1][0], tSpan = Math.max(1, tMax - tMin);
    var vals = pts.map(function (p) { return p[1]; });
    if (opts.zero) vals.push(0);
    var vMin = Math.min.apply(null, vals), vMax = Math.max.apply(null, vals);
    if (vMax - vMin < 0.5) { vMin -= 0.5; vMax += 0.5; }
    var xOf = function (t) { return PL + ((t - tMin) / tSpan) * (W - PL - PR); };
    var yOf = function (v) { return PT + (1 - (v - vMin) / (vMax - vMin)) * (H - PT - PB); };
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + xOf(p[0]).toFixed(1) + " " + yOf(p[1]).toFixed(1); }).join(" ");
    var slack = window.SalishSlack;
    var day = slack && slack.daylight && opts.station && slack.daylight(opts.station, tMin, tMax);
    var s = day && slack.backdrop ? slack.backdrop(day, tMin, tMax, PL, W - PR, PT, H - PB) : "";
    // Both intervals are anchored only to the horizontal current station.
    function bands(windows, paint) {
      (windows || []).forEach(function (w) {
        var x1 = Math.max(PL, xOf(w[0])), x2 = Math.min(W - PR, xOf(w[1]));
        if (x2 > x1) s += '<rect x="' + x1.toFixed(1) + '" y="' + PT + '" width="' + (x2 - x1).toFixed(1) + '" height="' + (H - PT - PB) + '" ' + paint + '/>';
      });
    }
    bands(opts.fishing, 'fill="var(--st-tide,#1F7F78)" fill-opacity=".24"');
    bands(opts.weak, 'fill="none" stroke="currentColor" stroke-opacity=".55" stroke-dasharray="3 3"');
    if (opts.zero) {
      var y0 = yOf(0);
      s += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + y0.toFixed(1) + '" y2="' + y0.toFixed(1) + '" stroke="currentColor" stroke-opacity=".28" stroke-width="1" stroke-dasharray="3 3"/>';
      s += '<text x="' + (PL - 4) + '" y="' + (y0 + 4).toFixed(1) + '" text-anchor="end" font-size="12" fill="currentColor" opacity=".7">0</text>';
    }
    s += '<text x="' + (PL - 4) + '" y="' + (PT + 8) + '" text-anchor="end" font-size="12" fill="currentColor" opacity=".7">' + esc(vMax.toFixed(1)) + "</text>";
    s += '<text x="' + (PL - 4) + '" y="' + (H - PB) + '" text-anchor="end" font-size="12" fill="currentColor" opacity=".7">' + esc(vMin.toFixed(1)) + "</text>";
    s += '<path d="' + d + '" fill="none" stroke="' + esc(opts.color || "#1F7F78") + '" stroke-width="1.8" stroke-linejoin="round"/>';
    if (opts.targetMs >= tMin && opts.targetMs <= tMax) {
      var xm = xOf(opts.targetMs);
      s += '<line x1="' + xm.toFixed(1) + '" x2="' + xm.toFixed(1) + '" y1="' + PT + '" y2="' + (H - PB) + '" stroke="var(--st-accent-brass,#C9A441)" stroke-width="1.5"/>';
    }
    s += '<text x="' + PL + '" y="' + (H - 5) + '" font-size="12" fill="currentColor" opacity=".7">' + esc(ptTime(tMin)) + "</text>";
    s += '<text x="' + (W - PR) + '" y="' + (H - 5) + '" text-anchor="end" font-size="12" fill="currentColor" opacity=".7">' + esc(ptTime(tMax)) + "</text>";
    return '<svg class="rb-curve-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.ariaLabel + (day && day.label ? ". " + day.label : "")) + '">' + s + "</svg>" +
      (day && day.label ? '<p class="rb-curve-empty" data-rb-daylight>' + esc(day.label) + "</p>" : "");
  }

  function buildCurvesHTML(spec, localValid, tideInfo, tNow) {
    var html = '<div class="rb-curves">';
    // 1. Tide height (ft MLLW)
    if (tideInfo && tideInfo.sample) {
      var tName = tideInfo.st.station_name || tideInfo.st.name || tideInfo.id;
      html += '<div class="rb-curve-box" data-curve="tide">' +
        '<div class="rb-curve-head"><b>Tide height (ft MLLW)</b><span>' + esc(tName) + " · " + tideInfo.sample.value.toFixed(1) + " ft " + (tideInfo.sample.rising ? "rising" : "falling") + "</span></div>" +
        curveSVG({ pts: tideInfo.sample.pts, station: tideInfo.st, zero: false, color: "var(--tide,var(--st-tide,#1F7F78))", targetMs: tNow, ariaLabel: "NOAA predicted tide height in feet MLLW at " + tName }) +
        "</div>";
    } else {
      html += '<div class="rb-curve-box" data-curve="tide">' +
        '<div class="rb-curve-head"><b>Tide height (ft MLLW)</b><span>prediction unavailable</span></div>' +
        '<p class="rb-curve-empty">No valid NOAA tide height series loaded for this time.</p></div>';
    }
    // 2. Current speed & direction (kt, flood / ebb)
    var speedSeries = localValid && (localValid.feed.series_kt || localValid.feed.series);
    var curSample = Array.isArray(speedSeries) && speedSeries.length >= 2 ? sampleSeriesAt(speedSeries, tNow) : null;
    if (curSample) {
      var cName = spec.currentStation.spot || spec.currentStation.name || spec.currentStation.id;
      var weak = [], fishing = [];
      var first = curSample.pts[0][0], last = curSample.pts[curSample.pts.length - 1][0];
      (localValid.feed.events || []).forEach(function (e) {
        if (!e || e.type !== "slack") return;
        var t = Date.parse(e.time_utc), a = Date.parse(e.win_start_utc), b = Date.parse(e.win_end_utc);
        if (a < t && t < b && a < last && b > first) weak.push([a, b]);
        var span = window.SalishSlack && window.SalishSlack.fishingWindow(e);
        if (span && span[0] < last && span[1] > first) fishing.push(span);
      });
      var dirTxt = localValid.state.phase === "slack" ? "estimated weak current" : localValid.state.phase;
      var legend = [];
      if (fishing.length) legend.push("Teal marks the slack fishing window, 30 minutes either side of the predicted turn. Flow can still be strong.");
      if (weak.length) legend.push("Dashed outlines show estimated weak current (NOAA Table 4 slack windows, 0.5 kt column).");
      html += '<div class="rb-curve-box" data-curve="current">' +
        '<div class="rb-curve-head"><b>Current speed &amp; direction (kt)</b><span>' + esc(cName) + " · " + Math.abs(curSample.value).toFixed(1) + " kt " + esc(dirTxt) + "</span></div>" +
        curveSVG({ pts: curSample.pts, station: localValid.feed, zero: true, color: "var(--st-ebb,#5C7FA3)", weak: weak, fishing: fishing,
          targetMs: tNow, ariaLabel: "NOAA predicted current velocity in knots flood and ebb at " + cName + ". " + legend.join(" ") }) +
        (legend.length ? '<p class="rb-curve-empty">' + esc(legend.join(" ")) + "</p>" : "") +
        "</div>";
    } else if (localValid) {
      html += '<div class="rb-curve-box" data-curve="current">' +
        '<div class="rb-curve-head"><b>Current speed &amp; direction (kt)</b><span>' + esc(spec.currentStation.spot || spec.currentStation.name) + "</span></div>" +
        '<p class="rb-curve-empty">Slack prediction loaded (' + esc(ptTime(localValid.slackMs)) + " PT). Full velocity curve unavailable.</p></div>";
    } else {
      html += '<div class="rb-curve-box" data-curve="current">' +
        '<div class="rb-curve-head"><b>Current speed &amp; direction (kt)</b><span>prediction unavailable</span></div>' +
        '<p class="rb-curve-empty">No valid local NOAA current station prediction (&le;5 nm) loaded.</p></div>';
    }
    html += "</div>";
    return html;
  }

  function buildBookChips(spec) {
    var chips = [];
    var seen = {};
    function add(label, hash) {
      if (seen[hash]) return;
      seen[hash] = 1;
      chips.push({ label: label, href: "./book.html#" + hash });
    }
    var rigs = (spec.fish && Array.isArray(spec.fish.rigs)) ? spec.fish.rigs : [];
    rigs.slice(0, 3).forEach(function (r) {
      add(r.replace(/-/g, " ").replace(/^./, function (c) { return c.toUpperCase(); }), "ch-rigs");
    });
    if (!rigs.length) add("Rigs & knots", "ch-rigs");
    add("Tides vs currents", "tides-vs-currents");
    add("Slack current", "slack-current");
    if (Array.isArray(spec.speciesCalendar) && spec.speciesCalendar.some(function (c) { return /chinook|coho|pink|chum|sockeye/i.test(c.species || ""); })) {
      add("Salmon ID", "salmon-id");
    }
    return '<div class="rb-pills">' + chips.map(function (c) {
      return '<a class="rb-pill book" href="' + esc(c.href) + '">' + esc(c.label) + "</a>";
    }).join("") + "</div>";
  }

  function buildMonthStripHTML(spec) {
    var cal = Array.isArray(spec.speciesCalendar) ? spec.speciesCalendar : [];
    var cur = ptMonthYear(nowMs());
    if (cal.length) {
      return '<div class="rb-mstrip-wrap">' + cal.map(function (c) {
        var spRaw = String(c.species || "").trim();
        var spKey = spRaw.toLowerCase();
        var spName = spRaw.replace(/^./, function (ch) { return ch.toUpperCase(); });
        var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
        var months = Array.isArray(c.months)
          ? c.months.map(Number).filter(function (m) { return Number.isInteger(m) && m >= 1 && m <= 12; })
          : [];
        var activeNames = months.map(function (m) { return MONTH_FULL[m - 1]; });
        var inNow = months.indexOf(cur.m) >= 0 && !(odd && cur.y % 2 === 0);
        var cells = MONTH_INITIALS.map(function (init, idx) {
          var m = idx + 1;
          var full = MONTH_FULL[idx];
          var on = months.indexOf(m) >= 0;
          var isCur = m === cur.m;
          var cls = (on ? "on" : "") + (isCur ? " cur" : "");
          return '<span' + (cls ? ' class="' + cls.trim() + '"' : "") +
            ' data-month="' + m + '" data-month-name="' + full + '" data-active="' + (on ? "true" : "false") + '"' +
            ' title="' + esc(full + (on ? " (typical)" : "")) + '" aria-hidden="true"' +
            (isCur ? ' aria-current="true"' : "") + ">" + init + "</span>";
        }).join("");
        var barLabel = spName + " typical months" + (activeNames.length ? ": " + activeNames.join(", ") : ": none listed");
        var noteHtml = c.note ? '<p class="rb-mstrip-note">' + esc(c.note) + "</p>" : "";
        return '<div class="rb-mstrip-item" data-species="' + esc(spKey) + '" data-months="' + esc(months.join(",")) + '">' +
          '<div class="rb-mstrip-row' + (inNow ? " now" : "") + '" data-species="' + esc(spKey) + '" data-months="' + esc(months.join(",")) + '"><b>' +
          esc(spName + (odd ? " (odd)" : "")) + '</b><div class="rb-months-bar" role="img" aria-label="' + esc(barLabel) + '">' + cells + "</div></div>" +
          noteHtml + "</div>";
      }).join("") + "</div>";
    }
    // Fallback when only fish.species pills are supplied (keeps Typical framing & species visibility)
    var pills = (spec.fish && Array.isArray(spec.fish.species)) ? spec.fish.species : [];
    if (!pills.length) return '<p class="rb-fresh">No typical species calendar sourced for this hole yet.</p>';
    return '<div class="rb-pills">' + pills.slice(0, 8).map(function (sp) {
      return '<span class="rb-pill static' + (sp.inSeason ? " now" : "") + '">' + esc(sp.label) + "</span>";
    }).join("") + "</div>";
  }

  function monthContent(spec, t) {
    return '<p class="rb-tag">Typical months<span>' + esc(MONTHS[ptMonthYear(t).m - 1]) + " ringed</span></p>" +
      buildMonthStripHTML(spec) +
      '<p class="rb-fresh">Typical patterns only — not a live opening. Verify WDFW rules.</p>';
  }

  function renderHole12(spec) {
    var placeId = spec.id || ("hole:" + spec.name);
    var ddm = formatDDM(+spec.lat, +spec.lon);
    var hasWp = loadWaypoints().some(function (w) { return sameWaypoint(w, spec); });
    var tNow = nowMs();
    var offline = isOffline();
    var localValid = validLocalStation(spec.currentStation);
    var tideInfo = tideFor(spec, tNow);

    var emerg = window.SalishEmergency && window.SalishEmergency.evaluateForSpec
      ? window.SalishEmergency.evaluateForSpec(spec, spec.emergencyFeed, spec.emergencyOpts)
      : null;

    var reconA = isReconA();

    // Slot 1: Name, Marine Area, kind (<= 8 words)
    var reading = readingFor(spec);
    var slot1 = reconA ? renderHeadingA(spec, spec.kindLabel || "Hole", tNow, true) : renderHeading(spec, spec.kindLabel || "Hole", reading, true);

    // Slot 2: Fraunces serif answer line + honest NOAA slack prediction line
    var prediction = slackAnswer(spec.currentStation);
    var slackText = prediction || SLACK_UNKNOWN;
    var answerLine = canadianBank(spec) && /\bclosed\b/i.test(spec.summary || "") ? "" : holeAnswerLine(spec);
    var metaHtml = renderMetaHTML(spec);
    var slot2 = '<div class="rb-tier1" data-recon-tier1 data-slot="answer" data-slot-num="2">' +
      (metaHtml ? '<p class="rb-meta">' + metaHtml + "</p>" : "") +
      (answerLine || !canadianBank(spec) ? '<p class="rb-answer-line">' + esc(answerLine) + "</p>" : "") +
      '<p class="rb-answer" data-rb-answer>' + esc(slackText) + "</p>" +
      '<div data-rb-station>' + (prediction ? stationLine(spec.currentStation) : "") + "</div>" +
      "</div>";

    // Slot 3: 4 live chips + muted freshness line (never a noisy box)
    var slackChip = localValid
      ? '<span class="rb-lchip on" data-rb-slack-chip><b>Slack</b> ' + esc(ptTime(localValid.slackMs)) + "</span>"
      : '<span class="rb-lchip" data-rb-slack-chip><b>Slack</b> —</span>';
    var windChip = '<span class="rb-lchip" data-rb-wind-chip><b>Wind</b> —</span>';
    var tideChip = '<span class="rb-lchip" data-rb-tide-chip><b>Tide</b> ' + tideLabel(tideInfo) + "</span>";
    var ruleSummary = window.SalishEmergency && window.SalishEmergency.reconSummary
      ? window.SalishEmergency.reconSummary(emerg, offline)
      : { chip: offline ? "Offline" : "Check", alert: offline ? "Offline — check NWS directly" : "Check NWS marine forecast", date: "Check before going" };
    var alertChip = '<span class="rb-lchip ' + (ruleSummary.chip === "Active" ? "alert" : "warn") +
      '" data-rb-rules-chip><b>Rules</b> ' + esc(ruleSummary.chip) + "</span>";
    var slot3 = '<section class="rb-slot" data-slot="live-strip" data-slot-num="3">' +
      '<div class="rb-live-chips">' + slackChip + windChip + tideChip + alertChip + "</div>" +
      '<p class="rb-fresh" data-rb-prediction>' + esc(predictionNote(localValid, tideInfo)) + "</p>" +
      '<ul class="rb-now" data-rb-now hidden></ul></section>';

    // Slot 4: Typical month strip per species (explicitly labeled "Typical")
    var slot4 = '<section class="rb-slot" data-slot="months" data-slot-num="4">' +
      monthContent(spec, tNow) + "</section>";

    // Slot 5: Flood / Ebb play toggle
    var floodText = (spec.floodPlan && spec.floodPlan.text) || "";
    var ebbText = (spec.ebbPlan && spec.ebbPlan.text) || "";
    var slackTextNote = (spec.slackPlan && spec.slackPlan.text) || "";
    var selPlay = String(spec.primeTidePhase || "").toLowerCase() === "ebb" ? "ebb" : "flood";
    var activePlayText = selPlay === "ebb"
      ? (ebbText || "No guide-sourced ebb plan for this hole yet.")
      : (floodText || "No guide-sourced flood plan for this hole yet.");
    var slot5 = '<section class="rb-slot" data-slot="play" data-slot-num="5">' +
      '<p class="rb-tag">The play' + (spec.primeTidePhase ? "<span>Best: " + esc(spec.primeTidePhase) + "</span>" : "") + "</p>" +
      '<div class="rb-play-tabs" role="tablist" aria-label="Tide phase play">' +
      '<button type="button" class="rb-play-tab" role="tab" data-rb-play="flood" aria-selected="' + (selPlay === "flood") + '">Flood</button>' +
      '<button type="button" class="rb-play-tab" role="tab" data-rb-play="ebb" aria-selected="' + (selPlay === "ebb") + '">Ebb</button></div>' +
      '<p class="rb-play-text" role="tabpanel" data-rb-play-text>' + esc(activePlayText) + "</p>" +
      (slackTextNote ? '<p class="rb-play-meta"><b>Slack:</b> ' + esc(slackTextNote) + "</p>" : "") +
      (spec.verificationStatus ? '<p class="rb-play-meta">Source status: ' + esc(String(spec.verificationStatus).replace(/_/g, " ")) + (spec.asOf ? " · read " + esc(spec.asOf) : "") + "</p>" : "") +
      "</section>";

    // Slot 6: Facts grid (depth MLLW, rig, shore access, current station)
    var band = (spec.recon && spec.recon.band) || spec.depthBand || spec.prime_depth_band_ft_mllw || null;
    var depthFact = Array.isArray(band) && band.length === 2 ? (band[0] + "–" + band[1] + " ft MLLW") : "Not listed";
    var rigs = (spec.fish && Array.isArray(spec.fish.rigs)) ? spec.fish.rigs : [];
    var rigFact = rigs.length ? rigButton(rigs[0], false) : "Not listed";
    var shoreFact = (spec.shoreAccess && spec.shoreAccess.text) ? String(spec.shoreAccess.text).split(";")[0] : "Boat-focused / check access";
    var stFact = prediction && spec.currentStation
      ? esc((spec.currentStation.spot || spec.currentStation.name) + (Number.isFinite(spec.currentStation.distance_nm) ? " · " + spec.currentStation.distance_nm.toFixed(1) + " nm" : ""))
      : "No valid station ≤5 nm";
    var footprint = spec.heroSvg && safeURL(spec.heroUrl) ? renderFold("Area outline",
      '<div class="rb-footprint"><img loading="lazy" alt="Area overview from USGS imagery" src="' +
      esc(spec.heroUrl) + '" width="800" height="400" referrerpolicy="no-referrer">' + spec.heroSvg + "</div>", false) : "";
    var slot6 = '<section class="rb-slot" data-slot="facts" data-slot-num="6">' +
      '<p class="rb-tag">Facts</p>' +
      '<div class="rb-facts-grid">' +
      '<div class="rb-fact"><b>Depth MLLW</b><span>' + esc(depthFact) + "</span></div>" +
      '<div class="rb-fact"><b>Rig</b><span>' + rigFact + "</span></div>" +
      '<div class="rb-fact"><b>Shore access</b><span>' + esc(shoreFact) + "</span></div>" +
      '<div class="rb-fact"><b>Current station</b><span>' + stFact + "</span></div>" +
      "</div>" + footprint + "</section>";

    // Slot 7: Relevant Field Book rig & topic drill-through chips
    var slot7 = '<section class="rb-slot" data-slot="book-chips" data-slot-num="7">' +
      '<p class="rb-tag">In the Field Book</p>' +
      buildBookChips(spec) + "</section>";

    // Slot 8: NOAA tide & current curves
    var slot8 = '<section class="rb-slot" data-slot="curves" data-slot-num="8">' +
      '<p class="rb-tag">NOAA tide &amp; current</p>' +
      '<div data-rb-curves>' + buildCurvesHTML(spec, localValid, tideInfo, tNow) + "</div></section>";

    // Slot 9: Conditions now (nearest buoy, tide, alerts)
    var condTide = tideDetails(tideInfo);
    var slot9 = '<section class="rb-slot" data-slot="conditions" data-slot-num="9">' +
      '<p class="rb-tag">Conditions<span>Pacific time</span></p>' +
      '<dl class="rb-cond-rows">' +
      "<dt>Wind</dt><dd data-rb-cond-wind>Loading NWS forecast…</dd>" +
      "<dt>Tide</dt><dd data-rb-cond-tide>" + esc(condTide) + "</dd>" +
      "<dt>Alerts</dt><dd data-rb-cond-alert>" + esc(ruleSummary.alert) + "</dd>" +
      "</dl></section>";

    // Slot 10: Hazards & shore access
    var hz = (spec.when && Array.isArray(spec.when.hazards)) ? spec.when.hazards : [];
    var banner = spec.when && spec.when.banner;
    var hzItems = [];
    if (banner && banner.text) hzItems.push((banner.title ? banner.title + ": " : "") + banner.text);
    hz.forEach(function (z) { if (z) hzItems.push(z); });
    var shoreFull = (spec.shoreAccess && spec.shoreAccess.text) ? spec.shoreAccess.text : "";
    var slot10 = '<section class="rb-slot" data-slot="hazards" data-slot-num="10">' +
      '<p class="rb-tag">Hazards &amp; shore access</p>' +
      (hzItems.length ? '<ul class="rb-haz-list">' + hzItems.map(function (z) { return "<li>" + esc(z) + "</li>"; }).join("") + "</ul>" : '<p class="rb-fresh">No specific hazards listed — check NOAA chart and marine forecast.</p>') +
      (shoreFull ? '<p class="rb-play-meta" style="margin-top:8px"><b>Shore:</b> ' + esc(shoreFull) + "</p>" : "") +
      "</section>";

    // Slot 11: Rules (quiet WDFW/DOH links; amber/coral on active emergency rule or unverified/stale/offline!)
    var links = wdfwLinksFor(spec.marineArea, "hole", spec.when && spec.when.links, spec);
    var emergHtml = window.SalishEmergency && window.SalishEmergency.renderBannerHTML
      ? '<div data-rb-emergency-host>' + window.SalishEmergency.renderBannerHTML(emerg) + "</div>"
      : "";
    var rulesWarnFallback = "";
    if (!emergHtml) {
      if (offline) {
        rulesWarnFallback = '<div class="rb-banner closed" role="status"><b>Offline</b>Emergency rules cannot be verified offline. Check WDFW Emergency Rules before fishing.</div>';
      } else if (!emerg || !emerg.verified) {
        rulesWarnFallback = '<div class="rb-banner" data-rb-emergency="unverified" role="status"><b>Emergency rules</b><a class="rb-link" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules unverified — check WDFW ↗</a></div>';
      }
    }
    var slot11 = '<section class="rb-slot" data-slot="rules" data-slot-num="11">' +
      '<p class="rb-tag">Rules<span data-rb-rules-date>' + esc(ruleSummary.date) + "</span></p>" +
      emergHtml + rulesWarnFallback +
      '<div class="rb-links">' + links.map(function (l) {
        return '<a class="rb-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
      }).join("") + "</div></section>";

    // Slot 12: Save, Share, Sources (<details>), "Planning only — not for navigation."
    var seenSrc = {};
    var srcs = (spec.sources || []).filter(function (s) {
      if (!s || !(s.title || s.url)) return false;
      var u = safeURL(s.url);
      if (u) { if (seenSrc[u]) return false; seenSrc[u] = 1; }
      return true;
    });
    var srcListHtml = '<ul class="rb-list" data-rb-src-list>' + srcs.map(function (s) {
      var u = safeURL(s.url);
      var lbl = u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || u) + " ↗</a>" : esc(s.title || "");
      var meta = [sourceTag(s), s.as_of ? "read " + s.as_of : ""].filter(Boolean).join(" · ");
      return "<li>" + lbl + (meta ? " <small>(" + esc(meta) + ")</small>" : "") + "</li>";
    }).join("") + "</ul>";
    var slotSources = '<div data-slot="sources"' + (srcs.length ? "" : " hidden") + ">" +
      renderFold("Sources (" + srcs.length + ")", srcListHtml, false, 'data-sources="1"') + "</div>";

    var slot12 = '<section class="rb-slot" data-slot="footer" data-slot-num="12">' +
      '<div class="rb-acts">' +
      '<button type="button" class="rb-btn go' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Saved to My Water" : "Save to My Water") + "</button>" +
      '<button type="button" class="rb-btn" data-rb-share="1" disabled>Share</button>' +
      (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="1" aria-label="Copy public coordinates" disabled>Copy location</button>' : "") +
      "</div>" +
      '<div data-rb-wp-error role="alert" aria-atomic="true"></div>' +
      '<p class="rb-fb" data-rb-fb role="status" hidden></p>' +
      slotSources +
      '<p class="rb-safe">Planning only — not for navigation. <a href="' + WDFW_REGS + '" target="_blank" rel="noopener noreferrer">Check WDFW rules and seasons before you go ↗</a></p>' +
      '<div class="sp" hidden></div><div class="wxcard" hidden></div><div class="cr-strip" hidden></div>' +
      "</section>";

    if (reconA) {
      var holeBanner = spec.when && spec.when.banner;
      var holeBannerHtml = holeBanner && holeBanner.text
        ? '<div class="rb-banner' + (holeBanner.closed ? " closed" : "") + '" role="status"><b>' + esc(holeBanner.title || "Notice") + "</b>" + esc(holeBanner.text) + "</div>"
        : "";
      var holeEmergFallback = rulesWarnFallback;
      if (!emergHtml && !holeEmergFallback && hasUnverifiedDateContext()) {
        holeEmergFallback = '<div class="rb-banner" data-rb-emergency="unverified" role="status"><b>Emergency rules</b>Trip date is invalid or unverified — rules could not be checked for that day. <a class="rb-link" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules unverified — check WDFW ↗</a></div>';
      }
      var holeWarnings = '<div class="rb-a-warnings" data-rb-warnings="1">' +
        bankNotice(spec) + emergHtml + holeEmergFallback + holeBannerHtml +
        '<div class="rb-a-alerts" data-rb-alerts-slot="1" hidden></div></div>';
      var holeMedia = renderReconAMedia(spec, spec.kindLabel || "Hole", ddm);
      var holeRigPick = rigs.length ? rigButton(rigs[0], true) : "Not listed";
      var holeFactsA = '<section class="rb-slot rb-a-facts-sec" data-slot="facts" data-slot-num="6">' +
        '<p class="rb-tag">Decision facts</p>' +
        '<div class="rb-facts-grid rb-a-facts">' +
        '<div class="rb-fact"><b>Depth MLLW</b><span>' + esc(depthFact) + "</span></div>" +
        '<div class="rb-fact"><b>Rig</b><span>' + holeRigPick + "</span></div>" +
        '<div class="rb-fact"><b>Shore access</b><span>' + esc(shoreFact) + "</span></div>" +
        '<div class="rb-fact"><b>Current station</b><span>' + stFact + "</span></div>" +
        "</div></section>";
      var holeAccessA = renderAccessBlockA(spec, null, "");
      var holeActsA = '<div class="rb-acts">' +
        '<button type="button" class="rb-btn go' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Saved to My Water" : "Save to My Water") + "</button>" +
        '<button type="button" class="rb-btn" data-rb-share="1" disabled>Share</button>' +
        (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="1" aria-label="Copy public coordinates" disabled>Copy location</button>' : "") +
        "</div>" +
        '<div data-rb-wp-error role="alert" aria-atomic="true"></div>' +
        '<p class="rb-fb" data-rb-fb role="status" hidden></p>';
      var hzOnly = (spec.when && Array.isArray(spec.when.hazards)) ? spec.when.hazards.filter(Boolean) : [];
      var holeCondHazBody = '<div data-slot="conditions" data-slot-num="9">' +
        '<p class="rb-tag">Conditions<span>Pacific time</span></p>' +
        '<dl class="rb-cond-rows">' +
        "<dt>Wind</dt><dd data-rb-cond-wind>Loading NWS forecast…</dd>" +
        "<dt>Tide</dt><dd data-rb-cond-tide>" + esc(condTide) + "</dd>" +
        "<dt>Alerts</dt><dd data-rb-cond-alert>" + esc(ruleSummary.alert) + "</dd>" +
        "</dl></div>" +
        '<div class="rb-slot" data-slot="hazards" data-slot-num="10">' +
        '<p class="rb-tag">Hazards &amp; shore access</p>' +
        (hzOnly.length ? '<ul class="rb-haz-list">' + hzOnly.map(function (z) { return "<li>" + esc(z) + "</li>"; }).join("") + "</ul>" : '<p class="rb-fresh">No specific hazards listed — check NOAA chart and marine forecast.</p>') +
        (shoreFull ? '<p class="rb-play-meta" style="margin-top:8px"><b>Shore:</b> ' + esc(shoreFull) + "</p>" : "") +
        "</div>";
      var holeRulesLinksBody = '<div data-slot="rules" data-slot-num="11">' +
        '<p class="rb-tag">Rules<span data-rb-rules-date>' + esc(ruleSummary.date) + "</span></p>" +
        '<div class="rb-links">' + links.map(function (l) {
          return '<a class="rb-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
        }).join("") + "</div></div>";
      var holeDetailsA = '<section class="rb-slot rb-a-details" data-slot="details">' +
        renderFold("Typical months", '<div data-slot="months" data-slot-num="4">' + monthContent(spec, tNow) + "</div>", false) +
        renderFold("The play (Flood / Ebb)", '<div data-slot="play" data-slot-num="5">' +
          '<p class="rb-tag">The play' + (spec.primeTidePhase ? "<span>Best: " + esc(spec.primeTidePhase) + "</span>" : "") + "</p>" +
          '<div class="rb-play-tabs" role="tablist" aria-label="Tide phase play">' +
          '<button type="button" class="rb-play-tab" role="tab" data-rb-play="flood" aria-selected="' + (selPlay === "flood") + '">Flood</button>' +
          '<button type="button" class="rb-play-tab" role="tab" data-rb-play="ebb" aria-selected="' + (selPlay === "ebb") + '">Ebb</button></div>' +
          '<p class="rb-play-text" role="tabpanel" data-rb-play-text>' + esc(activePlayText) + "</p>" +
          (slackTextNote ? '<p class="rb-play-meta"><b>Slack:</b> ' + esc(slackTextNote) + "</p>" : "") +
          (spec.verificationStatus ? '<p class="rb-play-meta">Source status: ' + esc(String(spec.verificationStatus).replace(/_/g, " ")) + (spec.asOf ? " · read " + esc(spec.asOf) : "") + "</p>" : "") +
          "</div>", false) +
        renderFold("NOAA tide & current", '<div data-slot="curves" data-slot-num="8"><div data-rb-curves>' + buildCurvesHTML(spec, localValid, tideInfo, tNow) + "</div></div>", false) +
        renderFold("Conditions & hazards", holeCondHazBody, false) +
        renderFold("Rules & agency links", holeRulesLinksBody, false) +
        renderFold("In the Field Book", '<div data-slot="book-chips" data-slot-num="7">' + buildBookChips(spec) + "</div>", false) +
        footprint +
        "</section>";
      var holeFooterA = '<section class="rb-slot" data-slot="footer" data-slot-num="12">' +
        slotSources +
        '<p class="rb-safe">Planning only — not for navigation. <a href="' + WDFW_REGS + '" target="_blank" rel="noopener noreferrer">Check WDFW rules and seasons before you go ↗</a></p>' +
        '<div class="sp" hidden></div><div class="wxcard" hidden></div><div class="cr-strip" hidden></div>' +
        "</section>";
      return '<div class="rb-card rb-a" data-recon-a="1" data-recon-brief="hole" data-rb-layout="12-slot" data-rb-place-id="' + esc(placeId) +
        '" role="region" aria-label="Recon Card · ' + esc(spec.name) + '">' +
        slot1 + '<div class="rb-body">' +
        holeWarnings + slot2 + holeMedia + holeFactsA + holeAccessA + slot3 + renderCondCtaA() + holeActsA + readingLink(reading) + holeDetailsA + holeFooterA +
        "</div></div>";
    }

    return '<div class="rb-card" data-recon-brief="hole" data-rb-layout="12-slot" data-rb-place-id="' + esc(placeId) +
      '" role="region" aria-label="Recon Card · ' + esc(spec.name) + '">' +
      slot1 + '<div class="rb-body">' +
      bankNotice(spec) + slot2 + slot3 + readingLink(reading) + slot4 + slot5 + slot6 + slot7 + slot8 + slot9 + slot10 + slot11 + slot12 +
      "</div></div>";
  }

  // ---- Main renderer (dispatches 12-slot for holes, preserves strict warning order for launches/piers/beaches/freshwater) ----
  function render(spec) {
    if (!spec || typeof spec !== "object") return "";
    var kind = spec.kind || "place";
    if (kind === "hole" && !isInland(kind, spec)) {
      return renderHole12(spec);
    }
    var kindLabel = spec.kindLabel || ({ launch: "Launch", pier: "Pier", beach: "Beach", hole: "Hole", lake: "Lake", river: "River", pond: "Pond", reservoir: "Reservoir" }[kind] || "Place");
    var hasWp = loadWaypoints().some(function (w) { return sameWaypoint(w, spec); });
    var ddm = formatDDM(+spec.lat, +spec.lon);

    var reconA = isReconA();
    var tNowR = nowMs();
    var reading = readingFor(spec);
    var header = reconA ? renderHeadingA(spec, kindLabel, tNowR, false) : renderHeading(spec, kindLabel, reading, false);

    var inland = isInland(kind, spec), beach = kind === "beach";
    if (inland) {
      spec = Object.assign({}, spec, {
        marineArea: "", currentStation: null,
        meta: String(spec.meta || "").split("·").filter(function (s) { return !saltRow(s); }).join("·").trim(),
        nowLines: (spec.nowLines || []).filter(function (ln) { return !saltRow(typeof ln === "string" ? ln : ln && ln.text); }),
        recon: spec.recon ? { facts: spec.recon.facts, photo: spec.recon.photo } : null
      });
    }
    var mapped = spec.lat != null && spec.lon != null && isFinite(+spec.lat) && isFinite(+spec.lon);
    var route = inland ? spec.accessPoint : spec;
    var facility = inland && route && route.type === "address" && route.address &&
      route.source && route.source.title && /^https:\/\/[^/\s]+/i.test(route.source.url || "") ? route : null;
    if (inland && !(route && route.type !== "address" && Number.isFinite(route.lat) && Number.isFinite(route.lon) &&
        (route.lat !== +spec.lat || route.lon !== +spec.lon) &&
        Math.abs(route.lat) <= 90 && Math.abs(route.lon) <= 180 &&
        route.source && route.source.title && /^https:\/\/[^/\s]+/i.test(route.source.url || ""))) route = null;
    var dirUrl = "";
    if (mapped && route && (inland || kind === "launch" || kind === "pier" || kind === "beach")) {
      dirUrl = window.SalishTap && window.SalishTap.directionsUrl
        ? window.SalishTap.directionsUrl(+route.lat, +route.lon)
        : "https://www.google.com/maps/dir/?api=1&destination=" + (+route.lat).toFixed(6) + "," + (+route.lon).toFixed(6);
    }
    var accessUnknown = !!spec.accessUnknown || (kind === "beach" && (spec.answerTone === "warn" || spec.tone === "warn"));
    var demoteDir = accessUnknown || !!spec.demoteDirections || spec.answerTone === "closed" || !!(spec.when && spec.when.banner && spec.when.banner.closed) || kind === "river";
    var dirBtn = dirUrl
      ? '<a class="rb-btn' + (demoteDir ? "" : " go") + '" href="' + esc(dirUrl) + '" target="_blank" rel="noopener noreferrer">Directions ↗</a>'
      : "";
    var access = spec.accessSource || (accessUnknown && Array.isArray(spec.sources) && spec.sources[0] ? spec.sources[0] : null);
    var accessNoteHtml = "";
    if (kind === "beach" || access || accessUnknown) {
      var aUrl = access ? safeURL(access.url) : "";
      var aLabel = access && (access.title || access.label) ? (access.title || access.label) : "Site record";
      var aDate = access ? (access.as_of || access.readDate || "") : "";
      var aBody = access && access.regional
        ? "This link covers the broader area, not this parcel."
        : "Entry rights are not confirmed in this record.";
      var aSrcHtml = aUrl
        ? '<a data-access-source href="' + esc(aUrl) + '" target="_blank" rel="noopener noreferrer">Source: ' +
          esc(aLabel) + (aDate ? " · read " + aDate : "") + " ↗</a>"
        : '<span class="rb-access-src">Source: No site record listed</span>';
      accessNoteHtml = '<div class="rb-access-note" role="note"><b>Verify public access before visiting</b><p>' +
        esc(aBody) + "</p>" + aSrcHtml + "</div>";
    }
    var metaHtml = renderMetaHTML(spec);
    var answer = firstTimerAnswer(spec);
    var emerg = window.SalishEmergency && window.SalishEmergency.evaluateForSpec
      ? window.SalishEmergency.evaluateForSpec(spec, spec.emergencyFeed, spec.emergencyOpts)
      : null;
    var suppressOpen = window.SalishEmergency && window.SalishEmergency.suppressesOpenText
      ? window.SalishEmergency.suppressesOpenText(answer)
      : /\b(?:open|clear|no\s+restrictions?)\b/i.test(answer);
    if (emerg && emerg.suppressOpen && answer && suppressOpen) {
      answer = emerg.label;
    }
    var offline = isOffline();
    var emergHtml = window.SalishEmergency && window.SalishEmergency.renderBannerHTML
      ? '<div data-rb-emergency-host>' + window.SalishEmergency.renderBannerHTML(emerg) + "</div>"
      : "";
    var rulesWarnFallback = "";
    if (!emergHtml) {
      if (offline) {
        rulesWarnFallback = '<div class="rb-banner closed" role="status"><b>Offline</b>Emergency rules cannot be verified offline. Check WDFW Emergency Rules before fishing.</div>';
      } else if (hasUnverifiedDateContext()) {
        rulesWarnFallback = '<div class="rb-banner" data-rb-emergency="unverified" role="status"><b>Emergency rules</b>Trip date is invalid or unverified — rules could not be checked for that day. <a class="rb-link" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules unverified — check WDFW ↗</a></div>';
      } else if (emerg && !emerg.verified) {
        rulesWarnFallback = '<div class="rb-banner" data-rb-emergency="unverified" role="status"><b>Emergency rules</b><a class="rb-link" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules unverified — check WDFW ↗</a></div>';
      }
    }
    var restricted = inland && (spec.answerTone === "closed" || (spec.when && spec.when.banner && spec.when.banner.closed) || !!(emerg && emerg.status === "active_rule"));
    if (inland && (saltRow(answer) || /^in now\b/i.test(answer) || restricted)) {
      answer = restricted ? "Restriction noted. Verify this reach with WDFW." : "Check local WDFW rules before fishing.";
    }
    var tier1 = '<div class="rb-tier1" data-recon-tier1>' +
      (metaHtml ? '<p class="rb-meta">' + metaHtml + "</p>" : "") +
      (answer ? '<p class="rb-answer' + (restricted ? " closed" : inland && spec.answerTone === "active" ? "" : spec.answerTone ? " " + esc(spec.answerTone) : "") + '" data-rb-answer>' + esc(answer) + "</p>" : "") +
      accessNoteHtml +
      "</div>";
    var actions = '<div class="rb-acts">' +
        '<button type="button" class="rb-btn' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Waypoint" : "+ Waypoint") + "</button>" +
      (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="1" aria-label="Copy public coordinates" disabled>Copy location</button>' : "") +
        dirBtn +
      "</div>" +
      '<div data-rb-wp-error role="alert" aria-atomic="true"></div>' +
      '<p class="rb-fb" data-rb-fb role="status" hidden></p>';

    var nowLines = (spec.nowLines || []).filter(Boolean).slice(0, 2);
    var slotNow = '<section class="rb-slot" data-slot="now"' + (nowLines.length ? "" : " hidden") + ">" +
      '<p class="rb-tag">' + (inland ? "Local conditions" : "At the site") + "</p>" +
      '<ul class="rb-now" data-rb-now>' + nowLines.map(renderNowItem).join("") + "</ul></section>";

    var fish = beach ? {} : spec.fish || {};
    var marine = kind === "pier" || kind === "launch";
    var rigs = (fish.rigs || []).filter(function (r, i, a) {
      return typeof r === "string" && /^[a-z0-9-]+$/.test(r) && a.indexOf(r) === i;
    });
    var missing = '<span class="rb-unknown">Unknown here</span>';
    var hasPrimary = (fish.species && fish.species.length) || rigs.length;
    var fishDetails = fish.lines && fish.lines.length ? renderList(fish.lines) : "";
    var hasFish = hasPrimary || fishDetails;
    var slotFish = '<div class="rb-slot rb-fish-front"' + (hasFish ? ' data-slot="fish"' : "") + ">";
    if (!hasPrimary) {
      slotFish += '<span class="rb-unknown">Unknown here · ' + (marine ? "slack current, fish and suggested rig" : "fish and suggested rig") + "</span>";
    } else {
      if (marine) slotFish += '<div class="rb-quick"><span class="rb-tag">Slack current</span>' + missing + "</div>";
      var pillsHtml = fish.species && fish.species.length
        ? '<div class="rb-pills">' + fish.species.slice(0, 8).map(function (sp) {
          var sid = inland ? "" : speciesIdFromLabel(sp.label);
          var interactive = !!(sid || sp.rigId || sp.runId || sp.waterSp);
          var cls = "rb-pill" + (!inland && sp.inSeason ? " now" : "") + (interactive ? "" : " static");
          if (!interactive) return '<span class="' + cls + '">' + esc(sp.label) + "</span>";
          return '<button type="button" class="' + cls + '" aria-label="' + esc(sid ? "Open " + sp.label + " Fish guide" : sp.label) + '"' +
            (sid ? ' data-tap-species="' + esc(sid) + '"' : "") +
            (sp.runId ? ' data-rb-run="' + esc(sp.runId) + '"' : "") +
            (sp.rigId ? ' data-rb-rig="' + esc(sp.rigId) + '"' : "") +
            ">" + esc(sp.label) + "</button>";
        }).join("") + "</div>"
        : "";
      if (rigs.length > 1) {
        fishDetails += '<div class="rb-pills">' + rigs.slice(1).map(function (r) { return rigButton(r, false); }).join("") + "</div>";
      }
      slotFish += '<div class="rb-quick"><span class="rb-tag">Fish</span>' + (pillsHtml || missing) +
        '<span class="rb-tag">Suggested rig</span>' + (rigs.length ? '<div class="rb-pills">' + rigButton(rigs[0], true) + "</div>" : missing) + "</div>";
    }
    if (fishDetails) slotFish += renderFold(fish.foldLabel && !/^Species & rigs/i.test(fish.foldLabel) ? fish.foldLabel : "How to fish it", fishDetails, false);
    slotFish += "</div>";
    if (beach || (inland && !hasFish)) slotFish = "";

    var recon = spec.recon || null;
    var slotRecon = "";
    var cautions = [];
    var facts = (recon && recon.facts || []).slice(0, reconA ? 6 : 3).filter(function (fact) {
      if (inland && fact && saltRow(fact.k + " " + fact.v)) return false;
      if (!(dirBtn || reconA) || !fact || fact.k !== "Caution" || !fact.v) return true;
      if (cautions.indexOf(fact.v) < 0) cautions.push(fact.v);
      return false;
    });
    if (recon && (recon.plate || facts.length || recon.playbookHtml || (!reconA && recon.photo) || (recon.subHoles && recon.subHoles.length))) {
      var plateSvg = recon.plate ? depthPlateSVG(recon.plate) : "";
      var reconFolds = "";
      if (facts.length) reconFolds += inland ? renderList(facts) : renderFold("Place notes (" + facts.length + ")", renderList(facts), false);
      if (recon.playbookHtml) reconFolds += renderFold("Tide playbook", recon.playbookHtml, false);
      if (recon.band && window.SalishDepth) {
        reconFolds += '<div class="rb-acts"><button type="button" class="rb-btn" data-rb-band="' + esc(recon.band[0] + "," + recon.band[1]) + '">Show ' + esc(recon.band[0] + "–" + recon.band[1] + " ft") + " on map</button></div>";
      }
      if (recon.subHoles && recon.subHoles.length) {
        reconFolds += renderFold("Sub-holes (" + recon.subHoles.length + ")",
          '<div class="rb-pills" style="margin:4px 0 8px">' + recon.subHoles.map(function (sh) {
            return '<button type="button" class="rb-pill" data-rb-hole="' + esc(sh.id) + '">' + esc(sh.name) + "</button>";
          }).join("") + "</div>", false);
      }
      if (!reconA && recon.photo && safeURL(recon.photo.url)) {
        var ph = recon.photo;
        reconFolds += renderFold("Site photo",
          '<figure class="rb-photo"><img class="ld-img" src="' + esc(ph.url) + '" alt="' + esc(ph.alt || "Photo of " + spec.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
          "<figcaption>" + (ph.caption ? esc(ph.caption) + " · " : "") + esc(ph.author || "") + (ph.license ? " (" + esc(ph.license) + ")" : "") + "</figcaption></figure>", false);
      }
      slotRecon = '<section class="rb-slot" data-slot="' + (inland ? "water-notes" : "recon") + '">' +
        '<p class="rb-tag">' + (inland ? "Water notes" : "Site notes") + "</p>" + plateSvg + reconFolds + "</section>";
    }

    var stCr = beach ? null : spec.stockedCreel || null;
    if (inland && stCr && /\b(creel|fish per angler|marine area)\b/i.test(stCr.summary)) stCr = null;
    var slotStocked = '<section class="rb-slot" data-slot="stocked"' + (stCr && stCr.summary ? "" : " hidden") + ">" +
      '<p class="rb-tag">' + (inland ? "STOCKING" : "STOCKED / CREEL") + "</p>" +
      '<p class="rb-creel" data-rb-creel>' + (stCr && stCr.summary ? esc(stCr.summary) : "") + "</p>" +
      (stCr && stCr.detailsHtml ? renderFold(stCr.foldLabel || "Recent samples", stCr.detailsHtml, false) : "") +
      "</section>";
    if (beach) slotStocked = "";

    var when = spec.when || {};
    var links = beach && spec.beachChecks ? [{ label: "Emergency rules", url: WDFW_EMERG }] :
      wdfwLinksFor(spec.marineArea, kind, when.links, spec);
    var banner = when.banner;
    var bannerRepeatsCheck = !!(banner && !banner.closed && answer && /check/i.test(answer) &&
      (banner.text === answer || /^(check|verify) current launch status( before you go)?[.]?$/i.test(banner.text || "")));
    var bannerHtml = banner && !bannerRepeatsCheck
      ? '<div class="rb-banner' + (banner.closed ? " closed" : "") + '" role="status"><b>' + esc(banner.title) + "</b>" + esc(banner.text) + "</div>"
      : "";
    if (dirBtn || (inland && mapped) || facility) {
      var markerNote = "";
      if (facility) {
        markerNote = '<div class="rb-facility" role="note" data-rb-address>' +
          '<b>' + esc(facility.landmark || "Fishing access") + "</b>" +
          "<p>" + esc(facility.name) + "</p><p>" + esc(facility.address) + "</p>" +
          '<a href="' + esc(facility.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(facility.source.title) + " ↗</a>" +
          '<a href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(facility.address) +
          '" target="_blank" rel="noopener noreferrer">Look up the park address ↗</a>' +
          '<p>Driving entrance coordinates unverified. The map marker shows the lake center.</p></div>';
      } else if (inland) {
        markerNote = '<p class="rb-meta" role="note">' + (dirBtn
          ? 'Access point <a class="rb-link" href="' + esc(route.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(route.source.title) + "</a>. Waypoints use the water marker."
          : "The map marker locates the water. No public access point is verified here.") + "</p>";
      }
      var cautionHtml = cautions.map(function (text) {
        return (bannerHtml && banner.text === text) ? "" :
          '<div class="rb-banner" role="note"><b>Caution</b>' + esc(text) + "</div>";
      }).join("");
      actions = bannerHtml + cautionHtml + markerNote + actions;
      bannerHtml = "";
    }
    var whenFolds = "";
    if (!beach && when.calendarHtml) whenFolds += renderFold("Run months (Typical)", when.calendarHtml, false);
    if (when.facilities && when.facilities.length) whenFolds += renderFold("Parking & facilities", renderList(when.facilities), false);
    if (when.hazards && when.hazards.length) whenFolds += renderFold("Hazards (" + when.hazards.length + ")", renderList(when.hazards), false);
    var linksHtml = links.length
      ? '<div class="rb-links">' + links.map(function (l) {
        return '<a class="rb-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
      }).join("") + "</div>"
      : "";
    var checks = beach ? spec.beachChecks || "" : inland ? linksHtml : "";
    if (inland) linksHtml = "";
    var slotWhen = (bannerHtml || whenFolds || linksHtml)
      ? '<section class="rb-slot" data-slot="when"><p class="rb-tag">WHEN &amp; GO' + (when.passBadge ? "<span>" + esc(when.passBadge) + "</span>" : "") + "</p>" +
        bannerHtml + linksHtml + whenFolds + "</section>"
      : "";

    var seenSrc = {};
    var srcs = (spec.sources || []).filter(function (s) {
      if (!s || !(s.title || s.url)) return false;
      var u = safeURL(s.url);
      if (u) { if (seenSrc[u]) return false; seenSrc[u] = 1; }
      return true;
    });
    var srcListHtml = '<ul class="rb-list" data-rb-src-list>' + srcs.map(function (s) {
      var u = safeURL(s.url);
      var lbl = u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || u) + " ↗</a>" : esc(s.title || "");
      var meta = [sourceTag(s), s.as_of ? "read " + s.as_of : ""].filter(Boolean).join(" · ");
      return "<li>" + lbl + (meta ? " <small>(" + esc(meta) + ")</small>" : "") + "</li>";
    }).join("") + "</ul>";
    var slotSources = '<section class="rb-slot" data-slot="sources"' + (srcs.length ? "" : " hidden") + ">" +
      renderFold("Sources (" + srcs.length + ")", srcListHtml, false, 'data-sources="1"') + "</section>";

    var safety = '<p class="rb-safe">Planning only — not for navigation. <a href="' + WDFW_REGS + '" target="_blank" rel="noopener noreferrer">Check WDFW rules and seasons before you go ↗</a></p>' +
      '<div class="sp" hidden></div><div class="wxcard" hidden></div><div class="cr-strip" hidden></div>';

    var placeId = spec.id || (kind + ":" + spec.name);
    var camping = kind === "lake" && window.SalishLakeTrips && window.SalishLakeTrips.camping
      ? window.SalishLakeTrips.camping(String(spec.id || "").replace(/^water:/, "")) : "";

    if (reconA) {
      var pinnedBannerA = banner && !bannerRepeatsCheck
        ? '<div class="rb-banner' + (banner.closed ? " closed" : "") + '" role="status"><b>' + esc(banner.title) + "</b>" + esc(banner.text) + "</div>"
        : "";
      var pinnedCautionA = cautions.map(function (text) {
        return (pinnedBannerA && banner.text === text) ? "" :
          '<div class="rb-banner" role="note"><b>Caution</b>' + esc(text) + "</div>";
      }).join("");
      var warningsA = '<div class="rb-a-warnings" data-rb-warnings="1">' +
        emergHtml + rulesWarnFallback + pinnedBannerA + pinnedCautionA + accessNoteHtml + (beach ? (spec.beachChecks || "") : "") +
        '<div class="rb-a-alerts" data-rb-alerts-slot="1" hidden></div></div>';
      var tier1A = '<div class="rb-tier1" data-recon-tier1>' +
        (metaHtml ? '<p class="rb-meta">' + metaHtml + "</p>" : "") +
        (answer ? '<p class="rb-answer' + (restricted ? " closed" : inland && spec.answerTone === "active" ? "" : spec.answerTone ? " " + esc(spec.answerTone) : "") + '" data-rb-answer>' + esc(answer) + "</p>" : "") +
        "</div>";
      var mediaA = renderReconAMedia(spec, kindLabel, ddm);
      var decisionFacts = buildDecisionFactsA(facts, when.facilities, spec.ada, inland);
      var decisionFactKeys = {};
      decisionFacts.forEach(function (f) { decisionFactKeys[String(f.k || "").toLowerCase()] = 1; });
      var extraFactsA = facts.filter(function (f) { return f && f.k && !decisionFactKeys[String(f.k).toLowerCase()]; });
      var slotReconA = "";
      if (recon && (recon.plate || extraFactsA.length || recon.playbookHtml || (recon.band && window.SalishDepth) || (recon.subHoles && recon.subHoles.length))) {
        var plateSvgA = recon.plate ? depthPlateSVG(recon.plate) : "";
        var reconFoldsA = "";
        if (plateSvgA) reconFoldsA += renderFold(inland ? "Depth profile" : "Ramp / depth diagram", plateSvgA, false);
        if (extraFactsA.length) reconFoldsA += renderFold("More site notes (" + extraFactsA.length + ")", renderList(extraFactsA), false);
        if (recon.playbookHtml) reconFoldsA += renderFold("Tide playbook", recon.playbookHtml, false);
        if (recon.band && window.SalishDepth) {
          reconFoldsA += '<div class="rb-acts"><button type="button" class="rb-btn" data-rb-band="' + esc(recon.band[0] + "," + recon.band[1]) + '">Show ' + esc(recon.band[0] + "–" + recon.band[1] + " ft") + " on map</button></div>";
        }
        if (recon.subHoles && recon.subHoles.length) {
          reconFoldsA += renderFold("Sub-holes (" + recon.subHoles.length + ")",
            '<div class="rb-pills" style="margin:4px 0 8px">' + recon.subHoles.map(function (sh) {
              return '<button type="button" class="rb-pill" data-rb-hole="' + esc(sh.id) + '">' + esc(sh.name) + "</button>";
            }).join("") + "</div>", false);
        }
        if (reconFoldsA) {
          slotReconA = '<section class="rb-slot" data-slot="' + (inland ? "water-notes" : "recon") + '">' +
            '<p class="rb-tag">' + (inland ? "Water notes" : "Site notes") + "</p>" + reconFoldsA + "</section>";
        }
      }
      var factsGridA = decisionFacts.length
        ? '<section class="rb-slot rb-a-facts-sec" data-slot="facts"><p class="rb-tag">Key facts</p><div class="rb-facts-grid rb-a-facts">' +
          decisionFacts.map(function (f) {
            return '<div class="rb-fact"><b>' + esc(f.k) + "</b><span>" + esc(f.v) + "</span></div>";
          }).join("") + "</div></section>"
        : "";
      var markerNoteA = "";
      if (facility) {
        markerNoteA = '<div class="rb-facility" role="note" data-rb-address>' +
          "<b>" + esc(facility.landmark || "Fishing access") + "</b>" +
          "<p>" + esc(facility.name) + "</p><p>" + esc(facility.address) + "</p>" +
          '<a href="' + esc(facility.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(facility.source.title) + " ↗</a>" +
          '<a href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(facility.address) +
          '" target="_blank" rel="noopener noreferrer">Look up the park address ↗</a>' +
          "<p>Driving entrance coordinates unverified. The map marker shows the lake center.</p></div>";
      } else if (inland) {
        markerNoteA = '<p class="rb-meta" role="note">' + (dirBtn
          ? 'Access point <a class="rb-link" href="' + esc(route.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(route.source.title) + "</a>. Waypoints use the water marker."
          : "The map marker locates the water. No public access point is verified here.") + "</p>";
      }
      var accessBlockA = renderAccessBlockA(spec, facility, markerNoteA);
      var actionsA = '<div class="rb-acts">' +
        '<button type="button" class="rb-btn' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Waypoint" : "+ Waypoint") + "</button>" +
        (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="1" aria-label="Copy public coordinates" disabled>Copy location</button>' : "") +
        dirBtn +
        "</div>" +
        '<div data-rb-wp-error role="alert" aria-atomic="true"></div>' +
        '<p class="rb-fb" data-rb-fb role="status" hidden></p>';
      var agencyLinksA = links.length
        ? '<div class="rb-links">' + links.map(function (l) {
          return '<a class="rb-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
        }).join("") + "</div>"
        : "";
      var slotWhenA = (whenFolds || agencyLinksA)
        ? '<section class="rb-slot" data-slot="when"><p class="rb-tag">Rules &amp; details' + (when.passBadge ? "<span>" + esc(when.passBadge) + "</span>" : "") + "</p>" +
          agencyLinksA + whenFolds + "</section>"
        : "";
      var detailsWrapA = (slotReconA || slotStocked || camping || slotWhenA)
        ? '<div class="rb-a-details" data-slot="details">' + slotReconA + slotStocked + camping + slotWhenA + "</div>"
        : "";
      return '<div class="rb-card rb-a" data-recon-a="1" data-recon-brief="' + esc(kind) + '" data-rb-place-id="' + esc(placeId) +
        '" role="region" aria-label="Recon Card · ' + esc(spec.name) + '">' + header +
        '<div class="rb-body">' +
        warningsA + tier1A + mediaA + factsGridA + accessBlockA + slotNow + slotFish + renderCondCtaA() + actionsA + readingLink(reading) + detailsWrapA + slotSources + safety +
        "</div></div>";
    }

    var body = inland
      ? checks + emergHtml + rulesWarnFallback + (bannerHtml ? slotWhen : "") + actions + slotNow + tier1 + slotRecon + slotStocked + readingLink(reading) + slotFish + camping + (bannerHtml ? "" : slotWhen)
      : tier1 + slotFish + checks + emergHtml + rulesWarnFallback + actions + slotNow + readingLink(reading) + slotRecon + slotStocked + slotWhen;
    return '<div class="rb-card" data-recon-brief="' + esc(kind) + '" data-rb-place-id="' + esc(placeId) +
      '" role="region" aria-label="Recon Card · ' + esc(spec.name) + '">' + header +
      '<div class="rb-body">' + body + slotSources + safety + "</div></div>";
  }

  function readBeachHeader(headers, names) {
    if (!headers) return null;
    if (typeof headers.get === "function") {
      for (var i = 0; i < names.length; i++) {
        var v = headers.get(names[i]);
        if (v != null && v !== false) return v;
      }
    }
    if (typeof headers.forEach === "function") {
      var target = names[0];
      var found = null;
      headers.forEach(function (val, key) {
        if (found == null && String(key).toLowerCase() === target && val != null && val !== false) found = val;
      });
      if (found != null) return found;
    }
    return null;
  }
  function hasBeachHeader(headers, names) {
    if (!headers) return false;
    if (typeof headers.has === "function") {
      for (var i = 0; i < names.length; i++) {
        if (headers.has(names[i])) return true;
      }
    }
    return readBeachHeader(headers, names) != null;
  }
  function hasStrictBeachCacheHeader(headers) {
    if (window.SalishFetch && typeof window.SalishFetch.hasShellfishCacheHeader === "function") {
      return window.SalishFetch.hasShellfishCacheHeader(headers);
    }
    if (!headers) return false;
    if (hasBeachHeader(headers, ["x-st-from-cache", "X-ST-From-Cache", "X-St-From-Cache"]) ||
        hasBeachHeader(headers, ["x-salish-cached", "X-Salish-Cached"])) return true;
    var ageNames = ["age", "Age"];
    if (hasBeachHeader(headers, ageNames)) {
      var ageVal = readBeachHeader(headers, ageNames);
      if (ageVal == null || String(ageVal).trim() === "") return true;
      var ageParts = String(ageVal).split(",");
      for (var ai = 0; ai < ageParts.length; ai++) {
        var agePart = ageParts[ai].trim();
        if (!agePart || !/^\d+$/.test(agePart) || Number(agePart) > 0) return true;
      }
    }
    var cfNames = ["cf-cache-status", "CF-Cache-Status", "Cf-Cache-Status"];
    if (hasBeachHeader(headers, cfNames)) {
      var cfVal = readBeachHeader(headers, cfNames);
      if (cfVal == null || String(cfVal).trim() === "") return true;
      var cfParts = String(cfVal).split(",");
      for (var ci = 0; ci < cfParts.length; ci++) {
        var cfTok = cfParts[ci].trim().toUpperCase();
        if (cfTok !== "DYNAMIC" && cfTok !== "MISS" && cfTok !== "BYPASS" && cfTok !== "EXPIRED") return true;
      }
    }
    return false;
  }
  function raceBeachTimeout(promise, ms, controller) {
    if (typeof setTimeout !== "function" || !(ms > 0)) return promise;
    var timer = null;
    var settled = false;
    function cleanup() {
      if (timer != null && typeof clearTimeout === "function") {
        clearTimeout(timer);
        timer = null;
      }
    }
    return new Promise(function (resolve, reject) {
      timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        timer = null;
        if (controller) {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }
        reject(new Error("timeout"));
      }, ms);
      if (timer && typeof timer.unref === "function") timer.unref();
      if (controller && controller.signal && typeof controller.signal.addEventListener === "function") {
        controller.signal.addEventListener("abort", function () {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error("aborted"));
        });
      }
      Promise.resolve(promise).then(function (v) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(v);
      }, function (err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
    });
  }
  function clearBeachExpiryTimer() {
    if (beachExpTimer != null && typeof clearTimeout === "function") {
      clearTimeout(beachExpTimer);
      beachExpTimer = null;
    }
  }
  function cancelBeachReload() {
    beachReqGen++;
    if (beachReloadAbort) {
      try { beachReloadAbort.abort(); } catch (e) { /* ignore */ }
      beachReloadAbort = null;
    }
    beachReload = null;
    beachReconnectPair = null;
  }
  function pruneBeachCards() {
    var kept = [];
    for (var i = 0; i < activeBeachCards.length; i++) {
      if (activeBeachCards[i].isStillCurrent()) kept.push(activeBeachCards[i]);
    }
    activeBeachCards = kept;
    return activeBeachCards;
  }
  function rescheduleBeachExpiryTimer() {
    clearBeachExpiryTimer();
    var list = pruneBeachCards();
    if (!list.length || typeof setTimeout !== "function") return;
    var soonest = Infinity;
    for (var i = 0; i < list.length; i++) {
      if (list[i].expiresAt && list[i].expiresAt < soonest) soonest = list[i].expiresAt;
    }
    if (!Number.isFinite(soonest)) return;
    var delay = Math.max(1, soonest - Date.now());
    beachExpTimer = setTimeout(function () {
      beachExpTimer = null;
      var cur = pruneBeachCards();
      for (var j = 0; j < cur.length; j++) applyBeachBiotoxin(cur[j], cur[j].feed, true);
      rescheduleBeachExpiryTimer();
    }, delay);
    if (beachExpTimer && typeof beachExpTimer.unref === "function") beachExpTimer.unref();
  }
  function isValidBeachFeed(feed, now) {
    if (isOffline()) return false;
    if (!feed || typeof feed !== "object" || Array.isArray(feed)) return false;
    if (feed.status !== "ok" || feed.__fromCache === true || feed.stale === true || !!feed.error) return false;
    if (window.SalishFetch && typeof window.SalishFetch.isShellfishMetaRejected === "function" &&
        window.SalishFetch.isShellfishMetaRejected(feed)) return false;
    if (typeof feed.generated_utc !== "string") return false;
    var time = Date.parse(feed.generated_utc);
    if (!Number.isFinite(time)) return false;
    var ageMs = now - time;
    return ageMs >= 0 && ageMs < BEACH_STALE_MS;
  }
  function isShellPairPending() {
    return !!(window.SalishFetch && typeof window.SalishFetch.isShellfishPairPending === "function" &&
      window.SalishFetch.isShellfishPairPending());
  }
  function applyBeachBiotoxin(binding, feed, skipReschedule) {
    if (!binding || !binding.isStillCurrent() || !binding.statusEl) return false;
    var now = Date.now();
    if (isShellPairPending() || !isValidBeachFeed(feed, now)) {
      binding.feed = null;
      binding.expiresAt = 0;
      binding.statusEl.textContent = BEACH_BIOTOXIN_FALLBACK;
      if (!skipReschedule) rescheduleBeachExpiryTimer();
      return true;
    }
    var time = Date.parse(feed.generated_utc);
    binding.feed = feed;
    binding.expiresAt = time + BEACH_STALE_MS;
    binding.statusEl.textContent = BEACH_BIOTOXIN_FALLBACK + " Regional data read " +
      new Date(time).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric",
        year: "numeric", hour: "numeric", minute: "2-digit" }) + " PT.";
    if (!skipReschedule) rescheduleBeachExpiryTimer();
    return true;
  }
  function fetchShellfishMeta(forceLive, reqGen, eventType) {
    if (isOffline()) return Promise.resolve(null);
    if (beachReload && beachReloadGen === reqGen) return beachReload;
    if (beachReloadAbort) {
      try { beachReloadAbort.abort(); } catch (e) { /* ignore */ }
      beachReloadAbort = null;
    }
    beachReloadGen = reqGen;
    var AC = typeof AbortController === "function" ? AbortController
      : (typeof window !== "undefined" && typeof window.AbortController === "function" ? window.AbortController : null);
    var controller = AC ? new AC() : null;
    var signal = controller ? controller.signal : null;
    beachReloadAbort = controller;
    var req;
    if (window.SalishFetch && typeof window.SalishFetch.shellfishMeta === "function") {
      req = raceBeachTimeout(
        window.SalishFetch.shellfishMeta({
          force: !!forceLive,
          signal: signal,
          eventType: eventType || (forceLive ? "reload" : "initial"),
          consumer: "recon"
        }),
        BEACH_TIMEOUT_MS,
        controller
      );
    } else if (forceLive && typeof fetch === "function") {
      var init = signal ? { cache: "no-store", signal: signal } : { cache: "no-store" };
      req = raceBeachTimeout(
        fetch("./data/shellfish.json", init).then(function (r) {
          if (!r || !r.ok || r.redirected) return null;
          if (hasStrictBeachCacheHeader(r.headers)) return null;
          return r.json().then(function (d) {
            if (!d || typeof d !== "object" || Array.isArray(d) || d.__fromCache === true) return null;
            return d;
          });
        }),
        BEACH_TIMEOUT_MS,
        controller
      );
    } else if (window.fetchOnce) {
      req = window.fetchOnce("./data/shellfish.json");
    } else if (typeof fetch === "function") {
      var initOnce = signal ? { cache: "no-store", signal: signal } : { cache: "no-store" };
      req = raceBeachTimeout(
        fetch("./data/shellfish.json", initOnce).then(function (r) {
          if (!r || !r.ok || r.redirected) return null;
          if (hasStrictBeachCacheHeader(r.headers)) return null;
          return r.json().then(function (d) {
            if (!d || typeof d !== "object" || Array.isArray(d) || d.__fromCache === true) return null;
            return d;
          });
        }),
        BEACH_TIMEOUT_MS,
        controller
      );
    } else {
      req = Promise.resolve(null);
    }
    var p = Promise.resolve(req).catch(function () { return null; }).then(function (d) {
      if (beachReloadAbort === controller) beachReloadAbort = null;
      if (beachReload === p) {
        beachReload = null;
        beachReconnectPair = null;
      }
      return d;
    });
    beachReload = p;
    return p;
  }
  function onBeachCardClosed() {
    if (!pruneBeachCards().length) {
      cancelBeachReload();
      clearBeachExpiryTimer();
    } else {
      rescheduleBeachExpiryTimer();
    }
  }
  function onBeachReconnect(ev) {
    var evType = ev && typeof ev.type === "string" ? ev.type : "";
    var current = pruneBeachCards();
    if (!current.length) {
      cancelBeachReload();
      clearBeachExpiryTimer();
      return;
    }
    if (isOffline()) {
      cancelBeachReload();
      for (var i = 0; i < current.length; i++) applyBeachBiotoxin(current[i], null, true);
      clearBeachExpiryTimer();
      return;
    }
    var isOnlinePair = !!(evType === "salish:online" && window.SalishFetch &&
      typeof window.SalishFetch._inOnlineDispatch === "function" && window.SalishFetch._inOnlineDispatch());
    var keepOnlinePair = !!(isOnlinePair && beachReconnectPair === "online");
    if (beachReload && beachReconnectPair &&
        (evType === beachReconnectPair || keepOnlinePair)) {
      if (!keepOnlinePair) beachReconnectPair = null;
      return;
    }
    if (beachReconnectPending) return;
    beachReconnectPending = true;
    Promise.resolve().then(function () { beachReconnectPending = false; });
    for (var k = 0; k < current.length; k++) applyBeachBiotoxin(current[k], null, true);
    clearBeachExpiryTimer();
    var reqGen = ++beachReqGen;
    var p = fetchShellfishMeta(true, reqGen, evType || "reload");
    beachReconnectPair = beachReload ? (evType === "online" ? "salish:online" : (evType === "salish:online" ? "online" : null)) : null;
    p.then(function (feed) {
      if (reqGen !== beachReqGen) return;
      var list = pruneBeachCards();
      for (var j = 0; j < list.length; j++) applyBeachBiotoxin(list[j], feed, true);
      rescheduleBeachExpiryTimer();
    }).catch(function () {});
  }
  function ensureBeachLifecycleWired() {
    if (beachLifecycleWired) return;
    beachLifecycleWired = true;
    if (window.SalishFetch && typeof window.SalishFetch.onShellfishMetaInvalidated === "function") {
      window.SalishFetch.onShellfishMetaInvalidated(function () {
        var list = pruneBeachCards();
        for (var i = 0; i < list.length; i++) applyBeachBiotoxin(list[i], null, true);
        clearBeachExpiryTimer();
      });
    }
    if (window.SalishFetch && typeof window.SalishFetch.onShellfishPairVerified === "function") {
      window.SalishFetch.onShellfishPairVerified(function (verifiedMeta) {
        var list = pruneBeachCards();
        for (var i = 0; i < list.length; i++) applyBeachBiotoxin(list[i], verifiedMeta, true);
        rescheduleBeachExpiryTimer();
      });
    }
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("online", onBeachReconnect);
      window.addEventListener("salish:online", onBeachReconnect);
      window.addEventListener("pageshow", onBeachReconnect);
      window.addEventListener("salish:card-close", onBeachCardClosed);
      window.addEventListener("offline", function () {
        cancelBeachReload();
        var list = pruneBeachCards();
        for (var i = 0; i < list.length; i++) applyBeachBiotoxin(list[i], null, true);
        clearBeachExpiryTimer();
      });
    }
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        var visible = document.visibilityState ? document.visibilityState === "visible" : !document.hidden;
        if (visible) onBeachReconnect({ type: "visibilitychange" });
      });
    }
  }

  var activeWindCards = [];
  var windLifecycleWired = false;
  var windReconnectPending = false;
  function pruneWindCards() {
    var kept = [];
    for (var i = 0; i < activeWindCards.length; i++) {
      if (activeWindCards[i].isStillCurrent()) kept.push(activeWindCards[i]);
    }
    activeWindCards = kept;
    return activeWindCards;
  }
  function onWindReconnect(includePending) {
    if (windReconnectPending) return;
    windReconnectPending = true;
    Promise.resolve().then(function () { windReconnectPending = false; });
    var current = pruneWindCards();
    if (!current.length) return;
    if (isOffline()) return;
    for (var i = 0; i < current.length; i++) {
      if (current[i].state === "unavailable" || (includePending && current[i].state === "pending")) {
        current[i].requestWind();
      }
    }
  }
  function ensureWindLifecycleWired() {
    if (windLifecycleWired) return;
    windLifecycleWired = true;
    if (window.SalishTime && window.SalishTime.onChange) window.SalishTime.onChange(function () {
      pruneWindCards().forEach(function (b) { if (b.repaint) b.repaint(); });
    });
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("online", function () { onWindReconnect(true); });
      window.addEventListener("salish:online", function () { onWindReconnect(true); });
      window.addEventListener("pageshow", function () { onWindReconnect(false); });
    }
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        var visible = document.visibilityState ? document.visibilityState === "visible" : !document.hidden;
        if (visible) onWindReconnect(false);
      });
    }
  }

  function hydrateLive(cardEl, root, spec, placeId, token, cardKind, cardWater, openSeq) {
    function isStillCurrent() {
      return !!(
        isCardContainerOpen(cardEl, openSeq) &&
        root.isConnected !== false &&
        (typeof cardEl.contains !== "function" || cardEl.contains(root)) &&
        cardEl.getAttribute("data-rb-token") === token &&
        cardEl.getAttribute("data-rb-place-id") === placeId &&
        root.getAttribute("data-rb-token") === token &&
        root.getAttribute("data-rb-place-id") === placeId &&
        root.getAttribute("data-rb-kind") === cardKind &&
        root.getAttribute("data-rb-water") === cardWater
      );
    }
    if (window.SalishTap && window.SalishTap.ready && window.SalishTap.placeTagHTML) {
      var maHost = root.querySelector("[data-rb-ma]");
      if (maHost && maHost.querySelector(".tap-plain")) {
        var areaCode = maHost.getAttribute("data-rb-ma");
        Promise.resolve(window.SalishTap.ready()).then(function () {
          if (!isStillCurrent() || !maHost.isConnected) return;
          maHost.innerHTML = markHandledTag(window.SalishTap.placeTagHTML("MA " + areaCode, { marine_area: areaCode }));
        }).catch(function () {});
      }
    }
    if (window.SalishEmergency && window.SalishEmergency.hydrateReconCard) {
      window.SalishEmergency.hydrateReconCard(root, spec, isStillCurrent);
    }
    var lat = +spec.lat, lon = +spec.lon;
    if (!isFinite(lat) || !isFinite(lon)) return;
    if (spec.kind === "beach" && ((window.SalishFetch && typeof window.SalishFetch.shellfishMeta === "function") || window.fetchOnce || typeof fetch === "function")) {
      var status = root.querySelector("[data-rb-biotoxin]");
      if (status) {
        var beachBinding = { root: root, statusEl: status, isStillCurrent: isStillCurrent, feed: null, expiresAt: 0 };
        activeBeachCards = pruneBeachCards().filter(function (b) { return b.root !== root; });
        activeBeachCards.push(beachBinding);
        ensureBeachLifecycleWired();
        var reqGen = ++beachReqGen;
        fetchShellfishMeta(false, reqGen, "initial").then(function (feed) {
          if (reqGen !== beachReqGen) return;
          applyBeachBiotoxin(beachBinding, feed);
        }).catch(function () {});
      }
    } else {
      onBeachCardClosed();
    }
    if (window.SalishWeather && window.SalishWeather.hours) {
      var windReqSeq = 0;
      var windBinding = { root: root, state: "pending", isStillCurrent: isStillCurrent, requestWind: null };
      function isNewestWindReq(reqSeq) {
        return isStillCurrent() && reqSeq === windReqSeq && root._rbWindReqSeq === reqSeq;
      }
      function writeWindRow(text, state, chipText) {
        var ul = root.querySelector("[data-rb-now]"), sec = root.querySelector('[data-slot="now"]');
        if (ul && sec) {
          var li = ul.querySelector("[data-rb-wind]");
          var isNew = !li;
          if (isNew) {
            if (ul.children.length < 2) {
              li = document.createElement("li");
              li.setAttribute("data-rb-wind", "1");
            }
          }
          if (li) {
            li.setAttribute("data-rb-wind-state", state);
            li.textContent = text;
            if (isNew) ul.appendChild(li);
            sec.hidden = false;
          }
        }
        var wChip = root.querySelector("[data-rb-wind-chip]");
        if (wChip && chipText) wChip.innerHTML = "<b>Wind</b> " + esc(chipText);
        var wCond = root.querySelector("[data-rb-cond-wind]");
        if (wCond) wCond.textContent = text;
        windBinding.state = state;
        return true;
      }
      function showWindUnavailable(reqSeq) {
        if (!isNewestWindReq(reqSeq)) return;
        writeWindRow("Forecast unavailable", "unavailable", "—");
      }
      function requestWind() {
        if (!isStillCurrent() || !(window.SalishWeather && window.SalishWeather.hours)) return;
        var reqSeq = ++windReqSeq;
        root._rbWindReqSeq = reqSeq;
        windBinding.state = "pending";
        var req;
        windBinding.repaint = null;
        try { req = Promise.resolve(window.SalishWeather.hours(lat, lon, cardEl)); }
        catch (err) { req = Promise.reject(err); }
        function paintForecast(r) {
          if (!isNewestWindReq(reqSeq)) return;
          var tMs = nowMs();
          var hours = r && Array.isArray(r.hours) ? r.hours : [];
          var hr = hours.filter(function (x) {
            return x && Number.isFinite(x.t) && x.t <= tMs && tMs < x.t + 3600000 &&
              typeof x.kt === "number" && Number.isFinite(x.kt) && x.kt >= 0;
          }).sort(function (a, b) { return b.t - a.t; })[0];
          var asOf = r && r.asOf ? String(r.asOf).trim() : "";
          if (!hr || (r && r.degraded && !asOf)) {
            showWindUnavailable(reqSeq);
            return;
          }
          var dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
          var dir = (typeof hr.dir === "number" && Number.isFinite(hr.dir))
            ? dirs[((Math.round(hr.dir / 22.5) % 16) + 16) % 16] + " " : "";
          var kt = hr.kt === 0 ? 0 : hr.kt;
          var gust = (typeof hr.gust === "number" && Number.isFinite(hr.gust) && hr.gust >= 0)
            ? ", gusts " + (hr.gust === 0 ? 0 : hr.gust) + " kt" : "";
          var saved = r && r.degraded && asOf ? " (saved " + asOf + ")" : "";
          var stamp = new Date(hr.t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }) + " " + ptTime(hr.t) + " PT";
          var text = "Wind " + dir + kt + " kt (NWS fcst)" + gust + " · " + stamp + saved;
          if (writeWindRow(text, saved ? "saved" : "ok", dir + kt + " kt · NWS forecast for " + stamp + saved)) {
            var cond = root.querySelector("[data-rb-cond-wind]");
            if (cond) cond.textContent = "NWS forecast for " + stamp + " · " + dir + kt + " kt" + gust + saved;
            appendSource(root, "NWS point wind forecast", "https://forecast.weather.gov/MapClick.php?lat=" + lat.toFixed(4) + "&lon=" + lon.toFixed(4));
          }
        }
        req.then(function (r) {
          if (!isNewestWindReq(reqSeq)) return;
          windBinding.repaint = function () { paintForecast(r); };
          windBinding.repaint();
        }).catch(function () {
          showWindUnavailable(reqSeq);
        });
      }
      windBinding.requestWind = requestWind;
      activeWindCards = pruneWindCards().filter(function (b) { return b.root !== root; });
      activeWindCards.push(windBinding);
      ensureWindLifecycleWired();
      requestWind();
    }
    if (spec.kind !== "beach" && !isInland(spec.kind, spec) && window.SalishReports && window.SalishReports.ready && !spec.stockedCreel) {
      Promise.resolve(window.SalishReports.ready).then(function () {
        if (!isStillCurrent()) return;
        var rows = window.SalishReports.rows ? window.SalishReports.rows() : [];
        if (!rows.length) return;
        var area = spec.marineArea ? String(spec.marineArea) : "";
        var cutoff = Date.now() - 365 * 86400000;
        var matched = rows.filter(function (r) {
          var t = Date.parse(r.date || "");
          if (!isFinite(t) || t < cutoff) return false;
          if (area && String(r.area || "").replace(/^MA\s*/i, "") !== area) return false;
          return true;
        });
        if (!matched.length) return;
        matched.sort(function (a, b) { return Date.parse(b.date || "") - Date.parse(a.date || ""); });
        var anglers = 0, fish = 0;
        matched.forEach(function (r) {
          anglers += +(r.anglers || 0);
          var c = r.catch || {};
          Object.keys(c).forEach(function (k) { fish += +(c[k] || 0); });
        });
        if (!anglers) return;
        var rate = (fish / anglers).toFixed(2);
        var newest = matched[0].date || "", oldest = matched[matched.length - 1].date || "";
        var span = newest && oldest && oldest !== newest ? oldest + "–" + newest : newest;
        var sec = root.querySelector('[data-slot="stocked"]'), out = root.querySelector("[data-rb-creel]");
        if (sec && out) {
          var scopeLabel = area ? "Marine Area " + area : "all Puget Sound";
          out.textContent = "WDFW catch reports, " + scopeLabel + ": " + rate + " fish per angler from " + anglers + " anglers" + (span ? " · " + span : "");
          sec.hidden = false;
          appendSource(root, "WDFW Puget Sound creel reports", "https://wdfw.wa.gov/fishing/reports/creel/puget");
        }
      }).catch(function () {});
    }
  }

  function wire(cardEl, spec) {
    if (!cardEl) return;
    var root = cardEl.querySelector("[data-recon-brief]");
    if (!root || root._rbWired) return;
    root._rbWired = true;
    if (spec.kind === "hole" && !isInland(spec.kind, spec)) {
      root._rbCurrentStation = spec.currentStation;
      root._rbSpot = spec;
    }
    var placeId = String(spec.id || ((spec.kind || "place") + ":" + (spec.name || "")));
    var token = String(++HYDRATE_SEQ);
    var cardKind = String(spec.kind || "place");
    var cardWater = isInland(spec.kind, spec) ? "fresh" : "salt";
    var openSeq = typeof cardEl.getAttribute === "function" ? cardEl.getAttribute("data-card-open-seq") : null;
    root.setAttribute("data-rb-place-id", placeId);
    root.setAttribute("data-rb-token", token);
    root.setAttribute("data-rb-kind", cardKind);
    root.setAttribute("data-rb-water", cardWater);
    cardEl.setAttribute("data-rb-place-id", placeId);
    cardEl.setAttribute("data-rb-token", token);
    if (isReconA()) registerReconADate(cardEl, root, token);
    // Hide failed USGS footprint imagery cleanly (CSP-safe, zero broken icon).
    var fpImg = root.querySelector ? root.querySelector(".rb-footprint img") : null;
    if (fpImg) {
      var onFpErr = function () {
        if (cardEl.getAttribute && cardEl.getAttribute("data-rb-token") !== token) return;
        fpImg.hidden = true;
        if (fpImg.setAttribute) fpImg.setAttribute("data-img-error", "1");
        if (fpImg.parentNode && fpImg.parentNode.setAttribute) {
          fpImg.parentNode.setAttribute("data-media-state", "fallback");
        }
      };
      fpImg.onerror = onFpErr;
      if (typeof fpImg.addEventListener === "function") fpImg.addEventListener("error", onFpErr);
    }
    // Recon-A verified feature photo lifecycle (HYDRATE_SEQ token + CLS=0 fallback).
    var mediaImg = root.querySelector ? root.querySelector("[data-rb-media-img]") : null;
    if (mediaImg) {
      var mediaBox = (typeof mediaImg.closest === "function" && mediaImg.closest(".rb-a-media")) ||
        (root.querySelector && root.querySelector(".rb-a-media")) || mediaImg.parentNode;
      if (mediaBox && mediaBox.setAttribute) mediaBox.setAttribute("data-rb-media-token", token);
      if (mediaImg.setAttribute) mediaImg.setAttribute("data-rb-media-token", token);
      var mediaSettled = false;
      var isSameMediaToken = function () {
        if (cardEl.getAttribute && cardEl.getAttribute("data-rb-token") !== token) return false;
        if (root.getAttribute && root.getAttribute("data-rb-token") !== token) return false;
        if (mediaBox && mediaBox.getAttribute && mediaBox.getAttribute("data-rb-media-token") !== token) return false;
        if (cardEl.querySelector && cardEl.querySelector("[data-recon-brief]") && cardEl.querySelector("[data-recon-brief]") !== root) return false;
        return true;
      };
      var onMediaReady = function () {
        if (mediaSettled || !isSameMediaToken()) return;
        mediaSettled = true;
        if (mediaBox && mediaBox.setAttribute) mediaBox.setAttribute("data-media-state", "ready");
      };
      var onMediaError = function () {
        if (mediaSettled || !isSameMediaToken()) return;
        mediaSettled = true;
        mediaImg.hidden = true;
        if (mediaBox && mediaBox.setAttribute) mediaBox.setAttribute("data-media-state", "fallback");
      };
      mediaImg.onload = onMediaReady;
      mediaImg.onerror = onMediaError;
      if (typeof mediaImg.addEventListener === "function") {
        mediaImg.addEventListener("load", onMediaReady);
        mediaImg.addEventListener("error", onMediaError);
      }
      if (mediaImg.complete === true && typeof mediaImg.naturalWidth === "number") {
        if (mediaImg.naturalWidth > 0) onMediaReady();
        else onMediaError();
      }
    }
    var fb = root.querySelector("[data-rb-fb]");
    var guard = window.SalishPublicShare;
    var shareAction = root.querySelector("[data-rb-share]");
    var copyAction = root.querySelector("[data-rb-ddm]");
    var verifiedPoint = null, initialKind = spec.kind;
    function selected(preparing) {
      var cState = typeof cardEl.getAttribute === "function" ? cardEl.getAttribute("data-card-state") : null;
      var notClosing = !cardEl.hidden && cState !== "closing" && cState !== "closed";
      return (preparing || notClosing) && cardEl.querySelector("[data-recon-brief]") === root &&
        cardEl.getAttribute("data-rb-token") === token && root.getAttribute("data-rb-token") === token &&
        spec.id === placeId && spec.kind === initialKind && !spec.private && spec.public !== false;
    }
    function enableCopy(point) {
      if (!selected(true)) return;
      verifiedPoint = point;
      copyAction.disabled = !point;
      copyAction.title = point ? "Copy public coordinates" : "No verified public coordinates";
      copyAction.setAttribute("aria-label", point ? "Copy public coordinates " + formatDDM(point.lat, point.lon) : copyAction.title);
    }
    if (shareAction) {
      shareAction.disabled = !(guard && guard.marine(spec));
      shareAction.title = shareAction.disabled ? "No verified public link for this spot." : "Share public map link";
      if (shareAction.disabled && fb) fb.textContent = shareAction.title;
    }
    if (copyAction && guard) {
      var point = guard.coordinates(spec);
      if (point && typeof point.then === "function") point.then(enableCopy);
      else enableCopy(point);
    }
    function flash(msg) {
      if (!fb) return;
      fb.textContent = msg;
      fb.hidden = false;
      clearTimeout(fb._t);
      if (!/^https?:\/\//i.test(msg)) fb._t = setTimeout(function () { fb.hidden = true; }, 2600);
    }
    function copyPublic(value, success) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          Promise.resolve(navigator.clipboard.writeText(value)).then(function () {
            if (selected()) flash(success);
          }, function () { if (selected()) flash(value); });
          return;
        }
      } catch (err) { /* Manual copy can still use the verified value. */ }
      flash(value);
    }
    root.addEventListener("click", function (e) {
      var closeBtn = e.target.closest(".x");
      if (closeBtn) {
        clearDepthBand();
        onBeachCardClosed();
        return;
      }
      var condBtn = e.target.closest("[data-rb-open-conditions]");
      if (condBtn) {
        if (window.SalishReconA && typeof window.SalishReconA.openConditions === "function") {
          window.SalishReconA.openConditions(buildAnchorCtx(spec, placeId));
        }
        return;
      }
      var playTab = e.target.closest("[data-rb-play]");
      if (playTab) {
        var mode = playTab.getAttribute("data-rb-play");
        var tabs = root.querySelectorAll ? root.querySelectorAll("[data-rb-play]") : [];
        for (var i = 0; i < tabs.length; i++) {
          tabs[i].setAttribute("aria-selected", String(tabs[i] === playTab));
        }
        var pText = root.querySelector("[data-rb-play-text]");
        if (pText) {
          var nextCopy = mode === "ebb"
            ? ((spec.ebbPlan && spec.ebbPlan.text) || "No guide-sourced ebb plan for this hole yet.")
            : ((spec.floodPlan && spec.floodPlan.text) || "No guide-sourced flood plan for this hole yet.");
          pText.textContent = nextCopy;
        }
        return;
      }
      var shareBtn = e.target.closest("[data-rb-share]");
      if (shareBtn) {
        var share = selected() && shareBtn === shareAction && guard && guard.marine(spec);
        if (!share) { flash("No verified public link for this spot."); return; }
        // Cancellation or denial never implicitly copies anything.
        try {
          if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
            Promise.resolve(navigator.share(share)).catch(function (err) {
              if (selected() && (!err || err.name !== "AbortError")) flash("Sharing unavailable.");
            });
          } else copyPublic(share.url, "Public link copied");
        } catch (err) { flash("Sharing unavailable."); }
        return;
      }
      var station = e.target.closest("[data-rb-station] [data-tap-station]");
      if (station) {
        refreshCurrent(cardEl);
        if (!root.contains(station)) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      var maTap = e.target.closest("[data-rb-ma] [data-tap-place]");
      if (maTap && window.SalishTap && window.SalishTap.goPlace) {
        e.preventDefault();
        var placeLabel = maTap.getAttribute("data-tap-place");
        var ma = maTap.getAttribute("data-tap-ma") || undefined;
        var uid = maTap.getAttribute("data-tap-unit") || undefined;
        window.SalishTap.goPlace(placeLabel, {
          marine_area: ma,
          unitId: uid,
          backLabel: spec.name || "card",
          backFn: function () { open(spec, [+spec.lon, +spec.lat]); },
          onNavigate: function (phone) {
            if (phone && window.SalishCloseCard) window.SalishCloseCard();
          }
        });
        return;
      }
      var wp = e.target.closest("[data-rb-wp]");
      if (wp) {
        var notice = root.querySelector("[data-rb-wp-error]");
        var result = toggleWaypoint(spec, wp.getAttribute && wp.getAttribute("aria-pressed"));
        if (notice) notice.textContent = result.error || "";
        if (result.error) {
          if (fb) {
            clearTimeout(fb._t);
            fb.textContent = notice ? "" : result.error;
            fb.hidden = !!notice;
          }
          return;
        }
        var added = result.added;
        wp.classList.toggle("on", added);
        wp.setAttribute("aria-pressed", String(added));
        if (spec.kind === "hole") wp.textContent = added ? "✓ Saved to My Water" : "Save to My Water";
        else wp.textContent = added ? "✓ Waypoint" : "+ Waypoint";
        flash(result.synced ? "Waypoint list refreshed" : added ? "Waypoint saved" : "Waypoint removed");
        return;
      }
      var gpxBtn = e.target.closest("[data-rb-gpx]");
      if (gpxBtn) {
        downloadGPX(spec);
        flash("GPX saved · planning only");
        return;
      }
      var ddmBtn = e.target.closest("[data-rb-ddm]");
      if (ddmBtn) {
        if (!selected() || ddmBtn !== copyAction || !verifiedPoint || !guard) {
          flash("No verified public coordinates."); return;
        }
        var txt = formatDDM(verifiedPoint.lat, verifiedPoint.lon);
        if (txt) copyPublic(txt, "Copied " + txt);
        return;
      }
      var rig = e.target.closest("[data-rb-rig]");
      if (rig && window.SalishRigs) { window.SalishRigs.open({ id: rig.getAttribute("data-rb-rig") }); return; }
      var run = e.target.closest("[data-rb-run]");
      if (run && !run.hasAttribute("data-tap-species") && window.SalishRuns && window.SalishRuns.openRun) { window.SalishRuns.openRun(run.getAttribute("data-rb-run")); return; }
      var hole = e.target.closest("[data-rb-hole]");
      if (hole && window.SalishHotspots && window.SalishHotspots.open) { window.SalishHotspots.open(hole.getAttribute("data-rb-hole")); return; }
      var bandBtn = e.target.closest("[data-rb-band]");
      if (bandBtn && window.SalishDepth) {
        var parts = bandBtn.getAttribute("data-rb-band").split(",").map(Number);
        if (typeof window.SalishDepth.setTargetBand === "function") {
          window.SalishDepth.setTargetBand(parts);
        } else {
          var box = document.querySelector('input[data-layer="bands"]');
          if (box && !box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); }
          window.SalishDepth.setVisible(true);
          window.SalishDepth.highlight(parts[0], parts[1]);
        }
        bandBtn.textContent = "✓ " + parts[0] + "–" + parts[1] + " ft on map";
      }
    });
    hydrateLive(cardEl, root, spec, placeId, token, cardKind, cardWater, openSeq);
    if (typeof spec.onWire === "function") spec.onWire(cardEl);
  }

  function open(spec, lngLat, opts) {
    syncDepthBand(spec);
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard(render(spec), lngLat, opts);
    var cardEl = document.getElementById("card");
    if (cardEl) wire(cardEl, spec);
  }

  function close() {
    clearDepthBand();
    if (window.SalishCloseCard) window.SalishCloseCard();
    onBeachCardClosed();
  }

  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("salish:card-close", clearDepthBand);
  }

  function tier1WordCount(cardEl) {
    var el = (cardEl || document).querySelector("[data-recon-tier1]");
    if (!el) return 0;
    var text = (el.innerText || "").trim();
    return text ? text.split(/\s+/).filter(Boolean).length : 0;
  }

  window.SalishRecon = {
    render: render,
    refreshCurrent: refreshCurrent,
    open: open,
    close: close,
    wire: wire,
    readingFor: readingFor,
    sourceTag: sourceTag,
    formatDDM: formatDDM,
    depthPlateSVG: depthPlateSVG,
    tier1WordCount: tier1WordCount,
    waypoints: loadWaypoints,
    isInland: isInland,
    isReconA: isReconA,
    isEligibleFeaturePhoto: isEligibleFeaturePhoto
  };
})();
