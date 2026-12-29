// SalishTides Recon Brief (DESIGN.md §25.1, §25.3, §25.4, §25.5):
// ONE shared 7-slot card for every tappable place: launches, piers, beaches,
// hotspots (and lakes when #44 merges).
//
// Slots (empty slots are completely hidden, never "N/A" or "Not listed"):
//   1. Header       name, area · depth/acres · access, answer-first line,
//                   optional credited photo, access warnings before Directions, + Waypoint, Copy DDM
//   2. NOW          <= 2 lines of live measured data (NOAA tide/current, NWS wind)
//   3. FISH & USE   species pills, one sourced line each (shore-first on piers/beaches)
//   4. RECON        Blackboard Blueprint cross-section / ramp / contour plate + <= 3 facts
//   5. STOCKED/CREEL latest WDFW plant, trap, or creel with n (hidden if none in 12 mo)
//   6. WHEN & GO    sourced run months, pass badge, remaining notices, official WDFW links only
//   7. Sources (N)  collapsed <details> listing every cited source + photo credit
//
// Exports window.SalishRecon = { render, open, wire, formatDDM, depthPlateSVG, tier1WordCount, waypoints }
(function () {
  "use strict";
  var WP_KEY = "st-waypoints";
  var HYDRATE_SEQ = 0;
  var BEACH_BIOTOXIN_FALLBACK = "Biotoxin status unknown. Check WA DOH today.";
  var activeBeachCards = [];
  var beachLifecycleWired = false;
  var beachReload = null;
  var beachReconnectPending = false;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WDFW_REGS = "https://wdfw.wa.gov/fishing/regulations";
  var WDFW_EMERG = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var WDFW_ACCESS = "https://wdfw.wa.gov/places-to-go/water-access-sites";
  var DOH_SHELL = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";
  var DOH_FISH = "https://doh.wa.gov/data-and-statistical-reports/washington-tracking-network-wtn/fish-advisories/fish-consumption-advisories-washington-state";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeURL(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function ptTime(ms) {
    return new Date(ms).toLocaleString("en-US", {
      timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", hour12: true
    });
  }
  function formatDDM(lat, lon) {
    if (!isFinite(lat) || !isFinite(lon)) return "";
    function part(v, pos, neg) {
      // Round whole thousandths first, so 59.9996 minutes carries into the next degree.
      var n = Math.round(Math.abs(v) * 60000), d = Math.floor(n / 60000);
      return d + "° " + ((n - d * 60000) / 1000).toFixed(3).padStart(6, "0") + "' " + (v < 0 ? neg : pos);
    }
    return part(lat, "N", "S") + ", " + part(lon, "E", "W");
  }
  function loadWaypoints() {
    try {
      var raw = JSON.parse(lsGet(WP_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveWaypoints(list) {
    lsSet(WP_KEY, JSON.stringify(list));
    try { window.dispatchEvent(new CustomEvent("salish:waypoints", { detail: { waypoints: list.slice() } })); } catch (e) { /* ignore */ }
  }
  function sameWaypoint(w, spec) {
    if (!w) return false;
    if (w.id === (spec.id || ((spec.kind || "place") + ":" + spec.name))) return true;
    // Launch details replace "launch:<name>" with "launch:<inventory id>".
    // Recognize both saved forms without conflating a dropped pin or another ramp.
    return spec.kind === "launch" && w.kind === "launch" && /^launch:/.test(w.id) &&
      w.name === spec.name && w.lat === +spec.lat && w.lon === +spec.lon;
  }
  function toggleWaypoint(spec) {
    var list = loadWaypoints(), id = spec.id || (spec.kind + ":" + spec.name);
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (sameWaypoint(list[i], spec)) { idx = i; break; }
    if (idx >= 0) {
      list.splice(idx, 1);
      saveWaypoints(list);
      return false;
    }
    list.push({ id: id, name: spec.name, kind: spec.kind || "place", lat: +spec.lat, lon: +spec.lon, saved_utc: new Date().toISOString() });
    saveWaypoints(list);
    return true;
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

  // ---- Blackboard Blueprint styles (DESIGN.md §25.1: 5-size scale 12/14/16/20/28, no cards inside cards) ----
  var css = [
    ".rb-card{background:var(--st-board-elevated,#0F1622);color:var(--st-chalk-primary,#F1F5F9)}",
    ".rb-head-hero{position:relative;height:auto;min-height:104px;display:flex;align-items:flex-end;overflow:hidden;background:var(--st-board-bg,#0B0E13)}",
    ".rb-head-hero .img{position:absolute;inset:0;background-size:cover;background-position:center}",
    ".rb-head-hero .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(11,14,19,.18) 0%,rgba(15,22,34,.94) 100%)}",
    ".rb-head-hero .x{position:absolute;top:10px;right:10px;z-index:1;width:44px;height:44px;border-radius:50%;border:1px solid var(--st-chalk-guide);background:rgba(11,14,19,.78);color:var(--st-on-canvas,#F1F5F9);font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center}",
    ".rb-head-hero .x:focus-visible,.rb-btn:focus-visible,.rb-pill:focus-visible,.rb-fold>summary:focus-visible,.rb-link:focus-visible,.rb-access-note a:focus-visible,.rb-station .tap-link:focus-visible{outline:2px solid var(--st-signal-active);outline-offset:2px}",
    ".rb-head-hero .rb-htitle{position:relative;inset:auto;padding:10px 64px 10px 16px;overflow-wrap:anywhere;color:var(--st-on-canvas)}",
    ".rb-kind{display:inline-flex;align-items:center;gap:6px;padding:2px 8px;border-radius:999px;font:700 12px/1.2 Inter,system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--st-cta-ink);background:var(--st-cta-bg)}",
    ".rb-kind.launch{background:#FBBF24}.rb-kind.pier{background:#38BDF8}.rb-kind.beach{background:#FB7185}.rb-kind.hole{background:#A3E635}.rb-kind.lake{background:var(--st-cta-bg)}.rb-kind.river{background:#60A5FA}",
    ".rb-htitle h3{margin:6px 0 0;font:700 20px/1.2 Inter,system-ui,sans-serif;letter-spacing:-.01em;color:var(--st-on-canvas)}",
    ".rb-body{padding:12px 16px 16px;background:var(--st-board-elevated)}",
    ".rb-meta{margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;font:500 12px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-muted);font-variant-numeric:tabular-nums}",
    ".rb-meta .tap-tag{font-size:12px;padding:4px 10px}",
    ".rb-meta .tap-plain{font-size:12px}",
    ".rb-answer{margin:8px 0 0;font:650 16px/1.3 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);font-variant-numeric:tabular-nums}",
    ".rb-answer:empty{display:none}",
    ".rb-answer.active{color:var(--st-signal-active)}.rb-answer.warn{color:var(--st-signal-warn)}.rb-answer.closed{color:var(--st-signal-closed)}",
    ".rb-access-note{margin:8px 0 0;padding:8px 10px;border-left:3px solid var(--st-signal-warn);border-radius:0 8px 8px 0;background:rgba(245,158,11,.12);font:400 14px/1.35 inherit;color:var(--st-chalk-primary)}",
    ".rb-access-note b{display:block;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--st-signal-warn);margin-bottom:2px}",
    ".rb-access-note p{margin:0}",
    ".rb-access-note a{display:inline-flex;align-items:center;min-height:44px;white-space:normal;color:var(--st-signal-active);font-size:12px;font-weight:650;text-decoration:underline;text-underline-offset:2px}",
    ".rb-access-note .rb-access-src{display:block;margin-top:4px;font-size:12px;color:var(--st-chalk-muted)}",
    ".rb-acts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}",
    ".rb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--st-chalk-guide);background:transparent;color:var(--st-chalk-primary);font:600 14px/1 Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer;white-space:nowrap}",
    ".rb-btn:hover{background:rgba(241,245,249,.08)}",
    ".rb-btn.on{border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".rb-btn.go{background:var(--st-cta-bg);border-color:var(--st-cta-bg);color:var(--st-cta-ink)}",
    ".rb-fb{margin:6px 0 0;font:600 12px/1.3 Inter,system-ui,sans-serif;color:var(--st-signal-active);font-variant-numeric:tabular-nums}",
    ".rb-slot{margin-top:16px;padding-top:16px;border-top:1px solid var(--st-chalk-line)}",
    ".rb-tag{margin:0 0 8px;font:700 12px/1.2 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted);display:flex;align-items:center;justify-content:space-between;gap:8px}",
    ".rb-tag span{font-weight:600;letter-spacing:0;text-transform:none;color:var(--st-signal-active)}",
    ".rb-now{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}",
    ".rb-now li{font:500 14px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);font-variant-numeric:tabular-nums}",
    ".rb-now li.warn{color:var(--st-signal-warn)}.rb-now li.active{color:var(--st-signal-active)}",
    ".rb-now .tap-link{font-size:14px;color:var(--st-signal-active)}",
    ".rb-card .cx-f a,.rb-card .cx-reach a{display:inline-flex;align-items:center;min-height:44px;white-space:nowrap}",
    ".rb-pills{display:flex;flex-wrap:wrap;gap:6px;margin:0}",
    ".rb-pill{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;border:1px solid var(--st-chalk-guide);background:transparent;color:var(--st-chalk-primary);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".rb-pill.now{border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".rb-pill.static{cursor:default}",
    ".rb-card .rb-kind{max-width:100%;flex-wrap:wrap}",
    "@media(max-width:899px){.card-scroll .rb-card .rb-head-hero .rb-htitle{padding-right:16px}.card-scroll .rb-card .rb-head-hero{min-height:84px}.rb-card[data-recon-brief=hole] .rb-meta{margin-top:0}}",
    ".rb-card .rb-quick{display:grid;grid-template-columns:80px minmax(0,1fr);align-items:center;gap:4px 8px;margin:6px 0 0}",
    ".rb-quick .rb-tag{margin:0;line-height:1.35}",
    ".rb-quick .rb-pill{max-width:100%;padding:5px 10px;line-height:1.25;text-align:left;overflow-wrap:anywhere;white-space:normal}",
    ".rb-quick .rb-unknown,.rb-station{color:var(--st-chalk-muted);font:500 14px/1.35 Inter,system-ui,sans-serif}",
    ".rb-station{margin:0;overflow-wrap:anywhere}.rb-station .tap-link{background:transparent;border:0;padding:0 2px;text-decoration:underline;text-underline-offset:3px;cursor:pointer;min-width:44px;min-height:44px;max-width:100%;white-space:normal;color:var(--st-signal-active);font-size:14px}",
    ".rb-card .rb-rig-pick{background:var(--st-cta-bg);color:var(--st-cta-ink);border-color:transparent}",
    "html[data-theme=\"light\"] .rb-card .rb-rig-pick{border-color:var(--st-signal-active,#14595C)}",
    ".rb-card .rb-fish-front{margin-top:6px;padding-top:6px}",
    ".rb-plate{display:block;width:100%;height:auto;margin:0 0 8px;border:1px solid var(--st-chalk-line);border-radius:12px;background:var(--st-board-elevated)}",
    ".rb-plate text{font:600 12px/1 Inter,system-ui,sans-serif;fill:#F1F5F9;font-variant-numeric:tabular-nums}",
    ".rb-plate .pmuted{fill:#94A3B8}",
    ".rb-plate .psig{fill:#22D3EE}.rb-plate .pwarn{fill:#F59E0B}",
    "html[data-theme=\"light\"] .rb-plate{background:#EFEAD8;border-color:rgba(26,43,42,.42)}",
    "html[data-theme=\"light\"] .rb-plate text{fill:#1A2B2A}",
    "html[data-theme=\"light\"] .rb-plate .pmuted{fill:#475A56}",
    "html[data-theme=\"light\"] .rb-plate .psig{fill:#0F5149}",
    "html[data-theme=\"light\"] .rb-plate .pwarn{fill:#92400E}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#F1F5F9\"]{stroke:#1A2B2A}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#22D3EE\"]{stroke:#0F5149}",
    "html[data-theme=\"light\"] .rb-plate [stroke=\"#F59E0B\"]{stroke:#92400E}",
    "html[data-theme=\"light\"] .rb-plate [fill=\"rgba(34,211,238,.14)\"]{fill:rgba(20,89,92,.14)}",
    ".rb-banner{margin:0 0 8px;padding:8px 12px;border-left:3px solid var(--st-signal-warn);background:rgba(245,158,11,.08);font:600 14px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-primary)}",
    ".rb-banner.closed{border-left-color:var(--st-signal-closed);background:rgba(239,68,68,.12);color:var(--st-chalk-primary)}",
    ".rb-banner b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-signal-warn);margin-bottom:2px}",
    ".rb-banner.closed b{color:var(--st-signal-closed)}",
    ".rb-links{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}",
    ".rb-link{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;border:1px solid var(--st-chalk-guide);color:var(--st-signal-active);font:600 14px/1 Inter,system-ui,sans-serif;text-decoration:none}",
    ".rb-link:hover{background:rgba(34,211,238,.1)}",
    ".rb-fold{margin:6px 0 0}",
    ".rb-fold>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:44px;cursor:pointer;font:600 14px/1.2 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);border-top:1px solid var(--st-chalk-line)}",
    ".rb-fold>summary::-webkit-details-marker{display:none}",
    ".rb-fold:first-child>summary{border-top:0}",
    ".rb-fold>summary::after{content:'▾';font-size:14px;color:var(--st-chalk-muted);margin-left:8px;transition:transform .15s}",
    ".rb-fold[open]>summary::after{transform:rotate(180deg)}",
    ".rb-list{list-style:none;margin:4px 0 8px;padding:0;display:flex;flex-direction:column;gap:6px}",
    ".rb-list li{font:400 14px/1.4 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);font-variant-numeric:tabular-nums}",
    ".rb-list b{color:var(--st-chalk-primary);font-weight:650}",
    ".rb-list small{color:var(--st-chalk-muted);font-size:12px}",
    ".rb-list a{color:var(--st-signal-active);padding:14px 0;margin:-14px 0;display:inline-block}",
    ".rb-photo{margin:6px 0 8px}",
    ".rb-photo img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:12px;background:var(--st-board-bg)}",
    ".rb-photo figcaption{margin-top:6px;font:400 12px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-muted)}",
    ".rb-photo figcaption a{color:var(--st-signal-active)}",
    ".rb-cal{width:100%;border-collapse:collapse;font:600 12px/1.2 Inter,system-ui,sans-serif;table-layout:fixed;margin:4px 0 8px}",
    ".rb-cal th{color:var(--st-chalk-muted);padding:3px 0;text-align:center}",
    ".rb-cal th.spn{text-align:left;width:78px;color:var(--st-chalk-primary)}",
    ".rb-cal td{height:16px;padding:1px}.rb-cal td i{display:block;height:12px;border-radius:2px;background:rgba(241,245,249,.08)}",
    ".rb-cal td.on i{background:var(--st-signal-active)}.rb-cal td.cur i{outline:1px solid var(--st-chalk-primary)}",
    ".rb-creel{margin:0;font:500 14px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);font-variant-numeric:tabular-nums}",
    ".rb-beach-checks{font:500 14px/1.45 Inter,system-ui,sans-serif;color:var(--st-ink-chalk)}",
    ".rb-beach-checks p{margin:0;padding:8px 0;border-top:1px solid var(--st-divider-passive)}",
    ".rb-beach-checks a{color:var(--st-signal-active);font-weight:700;text-decoration:underline}",
    ".rb-safe{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--st-chalk-line);font:400 12px/1.4 Inter,system-ui,sans-serif;color:var(--st-chalk-muted)}",
    ".rb-safe a{color:var(--st-signal-active);padding:14px 0;margin:-14px 0;display:inline-block}",
    ".rb-play{display:flex;flex-direction:column;gap:8px;margin:4px 0 8px}",
    ".rb-play div{padding:8px 0 0;border-top:1px solid var(--st-chalk-line);font:400 14px/1.4 Inter,system-ui,sans-serif}",
    ".rb-play div:first-child{border-top:0;padding-top:0}",
    ".rb-play b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-chalk-muted);margin-bottom:2px}",
    ".rb-play div.now b{color:var(--st-signal-active)}"
  ].join("\n");
  var stEl = document.createElement("style");
  stEl.id = "recon-css";
  stEl.textContent = css;
  document.head.appendChild(stEl);

  // ---- Blackboard Blueprint SVG drawings (§25.1 / §25.7: #0F1622 plate, 1.5 px #F1F5F9, 1 px dashed, 12 px labels) ----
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
        '<rect x="16" y="' + y0.toFixed(1) + '" width="288" height="' + Math.max(8, y1 - y0).toFixed(1) + '" fill="rgba(34,211,238,.14)" stroke="#22D3EE" stroke-width="1" stroke-dasharray="3 3"/>' +
        '<path d="' + profile + '" fill="none" stroke="#F1F5F9" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<text x="304" y="98" text-anchor="end" class="pmuted">Schematic · ' + esc(opts.label || "Depth profile") + "</text></svg>";
    }
    if (opts.mode === "ramp" && typeof opts.limitFt === "number") {
      var lim = opts.limitFt, cur = typeof opts.tideFt === "number" ? opts.tideFt : null;
      var loR = Math.min(-4, lim - 3, cur != null ? cur - 2 : 0), hiR = Math.max(12, lim + 4, cur != null ? cur + 2 : 12);
      var yr = function (ft) { return 86 - (ft - loR) / (hiR - loR) * 64; };
      var yLim = yr(lim), yCur = cur != null ? yr(cur) : null, warn = cur != null && cur < lim;
      var sig = warn ? "#F59E0B" : "#22D3EE", sigCls = warn ? "pwarn" : "psig";
      var stLab = opts.station ? opts.station + " " : "";
      return '<svg class="rb-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Schematic ramp low-tide limit ' + esc(lim.toFixed(1) + " feet MLLW") + '">' +
        '<path d="M16 26 L190 82 L304 88" fill="none" stroke="#F1F5F9" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<line x1="16" x2="304" y1="' + yLim.toFixed(1) + '" y2="' + yLim.toFixed(1) + '" stroke="' + sig + '" stroke-width="1" stroke-dasharray="4 3"/>' +
        '<text x="16" y="' + Math.max(16, yLim - 5).toFixed(1) + '" class="' + sigCls + '">Limit ' + esc((lim > 0 ? "+" : "") + lim.toFixed(1) + " ft") + "</text>" +
        (yCur != null ? '<line x1="16" x2="304" y1="' + yCur.toFixed(1) + '" y2="' + yCur.toFixed(1) + '" stroke="#22D3EE" stroke-width="1.5"/>' +
          '<text x="304" y="' + Math.max(16, yCur - 5).toFixed(1) + '" text-anchor="end" class="psig">' + esc(stLab + (cur > 0 ? "+" : "") + cur.toFixed(1) + " ft") + "</text>" : "") +
        '<text x="304" y="98" text-anchor="end" class="pmuted">Schematic ramp · MLLW</text></svg>';
    }
    if (opts.mode === "lake" && typeof opts.maxDepthFt === "number") {
      var md = Math.round(opts.maxDepthFt);
      return '<svg class="rb-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Lake depth contour plate, max depth ' + esc(md + " feet") + '">' +
        '<line x1="16" x2="304" y1="24" y2="24" stroke="#22D3EE" stroke-width="1.5"/>' +
        '<path d="M24 24 Q90 86 160 88 Q230 86 296 24" fill="none" stroke="#F1F5F9" stroke-width="1.5"/>' +
        '<line x1="160" x2="160" y1="24" y2="88" stroke="#F1F5F9" stroke-width="1" stroke-dasharray="3 3"/>' +
        '<text x="16" y="16" class="pmuted">Surface</text>' +
        '<text x="304" y="16" text-anchor="end" class="psig">Max ' + esc(md + " ft") + "</text>" +
        '<text x="304" y="98" text-anchor="end" class="pmuted">' + esc(opts.label || "Lake basin") + "</text></svg>";
    }
    return "";
  }

  // ---- Shared helpers for live data & clean WDFW links ----
  function wdfwLinksFor(area, kind, extra) {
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
    if (isInland(kind)) push("WA DOH fish advisories", DOH_FISH);
    if (kind === "beach") push("WA DOH shellfish", DOH_SHELL);
    if (kind === "launch" || kind === "pier") push("WDFW access", WDFW_ACCESS);
    (extra || []).forEach(function (l) {
      if (l && l.label && l.url && /wdfw\.wa\.gov|doh\.wa\.gov|ecology\.wa\.gov|dfo-mpo\.gc\.ca/i.test(l.url)) {
        push(l.label, l.url);
      }
    });
    return out.slice(0, 4);
  }
  function renderFold(title, bodyHtml, open, extraAttr) {
    if (!bodyHtml) return "";
    return '<details class="rb-fold"' + (extraAttr ? " " + extraAttr : "") + (open ? " open" : "") + "><summary>" + esc(title) + "</summary>" + bodyHtml + "</details>";
  }
  function markHandledTag(html) {
    return String(html || "").replace("<button ", '<button data-tap-handled="1" ');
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
  function shortMetaRest(rest) {
    return String(rest || "").split(/\s*·\s*/).filter(function (p) {
      p = String(p || "").trim();
      if (!p) return false;
      if (p.length > 42 && !/^Listed jurisdiction:/i.test(p)) return false;
      if (/jointly owned|managing entity/i.test(p)) return false;
      return true;
    }).join(" · ");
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
    // Generic weather and tide rows cannot establish a local current station.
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

  // The map's clock is the only time control. NOAA current events are separate
  // from tide heights. A distant station must never stand in for local slack.
  var SLACK_UNKNOWN = "Slack current unknown here";
  function slackAnswer(st) {
    if (!st || !st.id || !(st.spot || st.name)) return null;
    // Same >5 nautical mile "far from the hole" cutoff used in hotspots.js.
    if (st.note || !Number.isFinite(st.distance_nm) || st.distance_nm < 0 || st.distance_nm > 5) return null;
    var pred = window.SalishPredictions;
    var feed = pred && pred.currents && pred.currents[st.id];
    if (!feed || feed.status !== "ok" || !Array.isArray(feed.events) || !feed.events.length ||
        pred.__fromCache || !window.SalishCurrentState) return null;
    var now = window.SalishTime ? window.SalishTime.now() : Date.now();
    var state;
    try { state = window.SalishCurrentState(st.id, now); } catch (e) { return null; }
    var event = state && state.nextSlack;
    if (!event || !/^(flood|ebb|slack)$/.test(state.phase) || event.type !== "slack" ||
        !/(Z|[+-]00:00)$/i.test(event.time_utc || "")) return null;
    var t = Date.parse(event.time_utc);
    if (!(t > now) || !feed.events.some(function (e) {
      return e && e.type === "slack" && e.time_utc === event.time_utc;
    })) return null;
    var date = function (ms) { return new Date(ms).toLocaleDateString("en-US", {
      timeZone: "America/Los_Angeles", month: "short", day: "numeric"
    }); };
    var day = date(t) === date(now) ? "" : date(t) + " · ";
    return "Next slack current · " + day + ptTime(t) + " PT · prediction";
  }
  function refreshCurrent(cardEl) {
    var root = cardEl && cardEl.querySelector('[data-recon-brief="hole"]');
    var line = root && root.querySelector("[data-rb-answer]");
    if (!line) return;
    var prediction = slackAnswer(root._rbCurrentStation);
    var next = prediction || SLACK_UNKNOWN;
    if (line.textContent !== next) line.textContent = next;
    // Update both pieces together on late data, map-time changes and expiry.
    // Preserve keyboard focus when a valid prediction changes at the same station.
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
    return '<button type="button" class="rb-pill' + (primary ? ' rb-rig-pick' : '') + '" data-rb-rig="' +
      esc(id) + '" aria-label="Open rig ' + esc(label) + '">' + esc(label) + "</button>";
  }

  // ---- Main 7-slot renderer ----
  function isInland(kind) {
    return kind === "lake" || kind === "river" || kind === "reservoir";
  }
  function saltRow(line) {
    return /\b(MLLW|tides?|tidal|slack|ebb|flood current|current vectors?|marine area|MA\s*\d+)\b/i.test(line || "");
  }
  function render(spec) {
    var kind = spec.kind || "place";
    var kindLabel = spec.kindLabel || ({ launch: "Launch", pier: "Pier", beach: "Beach", hole: "Hole", lake: "Lake", river: "River" }[kind] || "Place");
    var hasWp = loadWaypoints().some(function (w) { return sameWaypoint(w, spec); });
    var ddm = formatDDM(+spec.lat, +spec.lon);

    // Slot 1: Header (name, area · depth/acres · access, answer-first line, + Waypoint, Copy DDM)
    var heroBg = spec.heroUrl ? "background-image:url('" + esc(spec.heroUrl) + "')" : "";
    var header = '<div class="rb-head-hero"><div class="img" style="' + heroBg + '">' + (spec.heroSvg || "") + '</div><div class="shade"></div>' +
      '<button type="button" class="x" aria-label="Close">×</button>' +
      '<div class="rb-htitle"><span class="rb-kind ' + esc(kind) + '">' + "Recon Card · " + esc(kindLabel) + "</span><h3>" + esc(spec.name) + "</h3></div></div>";

    // A lake label, mouth or stocking marker is not a road destination.
    // A separately sourced access point never changes the water's pin or copy coordinates.
    var inland = isInland(kind), beach = kind === "beach";
    // Do not mutate a shared or frozen provider record. The same guard applies
    // in water sheets, stocked-water cards and legacy card callers.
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
    if (inland && !(route && Number.isFinite(route.lat) && Number.isFinite(route.lon) &&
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
          esc(aLabel) + (aDate ? " · read " + esc(aDate) : "") + " ↗</a>"
        : '<span class="rb-access-src">Source: No site record listed</span>';
      accessNoteHtml = '<div class="rb-access-note" role="note"><b>Verify public access before visiting</b><p>' +
        esc(aBody) + "</p>" + aSrcHtml + "</div>";
    }
    var metaHtml = renderMetaHTML(spec);
    var prediction = kind === "hole" ? slackAnswer(spec.currentStation) : null;
    var answer = kind === "hole" ? prediction || SLACK_UNKNOWN : firstTimerAnswer(spec);
    var emerg = window.SalishEmergency && window.SalishEmergency.evaluateForSpec
      ? window.SalishEmergency.evaluateForSpec(spec, spec.emergencyFeed)
      : null;
    if (emerg && emerg.suppressOpen && answer && /\bopen\b/i.test(answer)) {
      answer = emerg.label;
    }
    var emergHtml = window.SalishEmergency && window.SalishEmergency.renderBannerHTML
      ? '<div data-rb-emergency-host>' + window.SalishEmergency.renderBannerHTML(emerg) + "</div>"
      : "";
    var restricted = inland && (spec.answerTone === "closed" || (spec.when && spec.when.banner && spec.when.banner.closed) || !!(emerg && emerg.status === "active_rule"));
    if (inland && (saltRow(answer) || /^in now\b/i.test(answer) || restricted)) {
      answer = restricted ? "Restriction noted. Verify this reach with WDFW." : "Check local WDFW rules before fishing.";
    }
    var tier1 = '<div class="rb-tier1" data-recon-tier1>' +
      (metaHtml ? '<p class="rb-meta">' + metaHtml + "</p>" : "") +
      ((answer || kind === "hole") ? '<p class="rb-answer' + (restricted ? " closed" : inland && spec.answerTone === "active" ? "" : spec.answerTone ? " " + esc(spec.answerTone) : "") + '" data-rb-answer>' + esc(answer) + "</p>" : "") +
      (kind === "hole" ? '<div data-rb-station>' + (prediction ? stationLine(spec.currentStation) : "") + '</div>' : "") +
      accessNoteHtml +
      "</div>";
    var actions = '<div class="rb-acts">' +
        '<button type="button" class="rb-btn' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Waypoint" : "+ Waypoint") + "</button>" +
        (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="' + esc(ddm) + '" aria-label="Copy coordinates ' + esc(ddm) + '">Copy location</button>' : "") +
        dirBtn +
      "</div>" +
      '<p class="rb-fb" data-rb-fb role="status" hidden></p>';

    // Slot 2: NOW (<= 2 lines of live measured data, hidden if none)
    var nowLines = (spec.nowLines || []).filter(Boolean).slice(0, 2);
    var slotNow = '<section class="rb-slot" data-slot="now"' + (nowLines.length ? "" : " hidden") + ">" +
      '<p class="rb-tag">NOW</p>' +
      '<ul class="rb-now" data-rb-now>' + nowLines.map(renderNowItem).join("") + "</ul></section>";

    // Slot 3: FISH & USE (species pills, one sourced line each in Tier 2, shore-first on piers/beaches)
    var fish = beach ? {} : spec.fish || {};
    var marine = kind === "pier" || kind === "launch";
    var rigs = (fish.rigs || []).filter(function (r, i, a) {
      return typeof r === "string" && /^[a-z0-9-]+$/.test(r) && a.indexOf(r) === i;
    });
    var missing = '<span class="rb-unknown">Unknown here</span>';
    var hasPrimary = (fish.species && fish.species.length) || rigs.length;
    var fishDetails = fish.lines && fish.lines.length ? renderList(fish.lines) : "";
    var hasFish = hasPrimary || fishDetails;
    var slotFish = '<div class="rb-slot rb-fish-front"' + (hasFish ? ' data-slot="fish"' : "") + '>';
    if (!hasPrimary) {
      slotFish += '<span class="rb-unknown">Unknown here · ' + (marine ? 'slack current, fish and suggested rig' : 'fish and suggested rig') + '</span>';
    } else {
      if (marine) slotFish += '<div class="rb-quick"><span class="rb-tag">Slack current</span>' + missing + '</div>';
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
        '<span class="rb-tag">Suggested rig</span>' + (rigs.length ? '<div class="rb-pills">' + rigButton(rigs[0], true) + '</div>' : missing) + '</div>';
    }
    if (fishDetails) slotFish += renderFold(fish.foldLabel && !/^Species & rigs/i.test(fish.foldLabel) ? fish.foldLabel : "How to fish it", fishDetails, false);
    slotFish += "</div>";
    if (beach || (inland && !hasFish)) slotFish = "";

    // Slot 4: RECON (Blackboard cross-section/ramp/contour plate + <= 3 sourced facts + optional photo/playbook in Tier 2)
    var recon = spec.recon || null;
    var slotRecon = "";
    // Launch cautions are supplied as place facts. Pull them out of the closed
    // fold when there is a route to offer. Never mutate the provider's record.
    var cautions = [];
    var facts = (recon && recon.facts || []).slice(0, 3).filter(function (fact) {
      if (inland && fact && saltRow(fact.k + " " + fact.v)) return false;
      if (!dirBtn || !fact || fact.k !== "Caution" || !fact.v) return true;
      if (cautions.indexOf(fact.v) < 0) cautions.push(fact.v);
      return false;
    });
    if (recon && (recon.plate || facts.length || recon.playbookHtml || recon.photo || (recon.subHoles && recon.subHoles.length))) {
      var plateSvg = recon.plate ? depthPlateSVG(recon.plate) : "";
      var reconFolds = "";
      if (facts.length) {
        reconFolds += renderFold("Place notes (" + facts.length + ")", renderList(facts), false);
      }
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
      if (recon.photo && safeURL(recon.photo.url)) {
        var ph = recon.photo;
        reconFolds += renderFold("Site photo",
          '<figure class="rb-photo"><img class="ld-img" src="' + esc(ph.url) + '" alt="' + esc(ph.alt || "Photo of " + spec.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
          "<figcaption>" + (ph.caption ? esc(ph.caption) + " · " : "") + esc(ph.author || "") + (ph.license ? " (" + esc(ph.license) + ")" : "") + "</figcaption></figure>", false);
      }
      // Water providers linkify the first "recon" fact as the marine outlet
      // on wire. Keep freshwater notes independent of that callback.
      slotRecon = '<section class="rb-slot" data-slot="' + (inland ? "water-notes" : "recon") + '">' +
        '<p class="rb-tag">RECON</p>' + plateSvg + reconFolds + "</section>";
    }

    // Slot 5: STOCKED / CREEL (latest plant, trap, or creel with n; hidden if none in 12 months)
    var stCr = beach ? null : spec.stockedCreel || null;
    if (inland && stCr && /\b(creel|fish per angler|marine area)\b/i.test(stCr.summary)) stCr = null;
    var slotStocked = '<section class="rb-slot" data-slot="stocked"' + (stCr && stCr.summary ? "" : " hidden") + ">" +
      '<p class="rb-tag">' + (inland ? "STOCKING" : "STOCKED / CREEL") + '</p>' +
      '<p class="rb-creel" data-rb-creel>' + (stCr && stCr.summary ? esc(stCr.summary) : "") + "</p>" +
      (stCr && stCr.detailsHtml ? renderFold(stCr.foldLabel || "Recent samples", stCr.detailsHtml, false) : "") +
      "</section>";
    if (beach) slotStocked = "";

    // Slot 6: WHEN & GO (sourced run months, pass badge, closure banner, WDFW links only)
    var when = spec.when || {};
    var links = beach && spec.beachChecks ? [{ label: "Emergency rules", url: WDFW_EMERG }] :
      wdfwLinksFor(spec.marineArea, kind, when.links);
    var banner = when.banner;
    // A generic check reminder must not hide a specific restriction simply
    // because its heading also contains "Check".
    var bannerRepeatsCheck = !!(banner && !banner.closed && answer && /check/i.test(answer) &&
      (banner.text === answer || /^(check|verify) current launch status( before you go)?[.]?$/i.test(banner.text || "")));
    var bannerHtml = banner && !bannerRepeatsCheck
      ? '<div class="rb-banner' + (banner.closed ? " closed" : "") + '" role="status"><b>' + esc(banner.title) + "</b>" + esc(banner.text) + "</div>"
      : "";
    // Keep the same visible DOM order for sighted and screen-reader users.
    // Keep water warnings ahead of the map, pin and copy controls even without a route.
    if (dirBtn || (inland && mapped)) {
      var markerNote = "";
      if (inland) {
        markerNote = '<p class="rb-meta" role="note">' + (dirBtn
          ? 'Access point <a class="rb-link" href="' + esc(route.source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(route.source.title) + '</a>. Waypoints use the water marker.'
          : 'The map marker locates the water. No public access point is verified here.') + '</p>';
      }
      var cautionHtml = cautions.map(function (text) {
        return (bannerHtml && banner.text === text) ? "" :
          '<div class="rb-banner" role="note"><b>Caution</b>' + esc(text) + '</div>';
      }).join("");
      actions = bannerHtml + cautionHtml + markerNote + actions;
      bannerHtml = "";
    }
    var whenFolds = "";
    if (!beach && when.calendarHtml) whenFolds += renderFold("Run months", when.calendarHtml, false);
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

    // Slot 7: Sources (N), collapsed (deduplicated by URL)
    var seenSrc = {};
    var srcs = (spec.sources || []).filter(function (s) {
      if (!s || !(s.title || s.url)) return false;
      var u = safeURL(s.url);
      if (u) {
        if (seenSrc[u]) return false;
        seenSrc[u] = 1;
      }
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

    // Hidden .sp and .wxcard sentinels prevent legacy species.js / weather.js from appending duplicate generic panels
    // outside the 7-slot Recon Brief structure. Live wind hydrates Slot 2 NOW directly via SalishWeather.hours.
    var safety = '<p class="rb-safe">Planning only — not for navigation. <a href="' + WDFW_REGS + '" target="_blank" rel="noopener noreferrer">Check WDFW rules and seasons before you go ↗</a></p>' +
      '<div class="sp" hidden></div><div class="wxcard" hidden></div><div class="cr-strip" hidden></div>';

    var placeId = spec.id || (kind + ":" + spec.name);
    var body = inland
      ? checks + emergHtml + (bannerHtml ? slotWhen : "") + actions + slotNow + tier1 + slotRecon + slotStocked + slotFish + (bannerHtml ? "" : slotWhen)
      : tier1 + slotFish + checks + emergHtml + actions + slotNow + slotRecon + slotStocked + slotWhen;
    return '<div class="rb-card" data-recon-brief="' + esc(kind) + '" data-rb-place-id="' + esc(placeId) + '">' + header +
      '<div class="rb-body">' + body + slotSources + safety + "</div></div>";
  }

  function pruneBeachCards() {
    var kept = [];
    for (var i = 0; i < activeBeachCards.length; i++) {
      if (activeBeachCards[i].isStillCurrent()) kept.push(activeBeachCards[i]);
    }
    activeBeachCards = kept;
    return activeBeachCards;
  }
  function applyBeachBiotoxin(binding, feed) {
    if (!binding || !binding.isStillCurrent() || !binding.statusEl) return false;
    var offline = typeof navigator !== "undefined" && navigator && navigator.onLine === false;
    if (offline || !feed || feed.status !== "ok" || feed.__fromCache) {
      binding.statusEl.textContent = BEACH_BIOTOXIN_FALLBACK;
      return true;
    }
    var time = Date.parse(feed.generated_utc);
    var now = Date.now();
    if (!Number.isFinite(time) || time > now) {
      binding.statusEl.textContent = BEACH_BIOTOXIN_FALLBACK;
      return true;
    }
    binding.statusEl.textContent = BEACH_BIOTOXIN_FALLBACK + " Regional data read " +
      new Date(time).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric",
        year: "numeric", hour: "numeric", minute: "2-digit" }) + " PT.";
    return true;
  }
  function fetchShellfishMeta(forceLive) {
    if (forceLive && typeof fetch === "function") {
      if (beachReload) return beachReload;
      beachReload = fetch("./data/shellfish.json", { cache: "no-store" }).then(function (r) {
        if (!r || !r.ok || r.redirected) return null;
        if (r.headers && r.headers.get && r.headers.get("x-st-from-cache") === "1") return null;
        return r.json();
      }).catch(function () { return null; }).then(function (d) {
        beachReload = null;
        return d;
      });
      return beachReload;
    }
    if (window.fetchOnce) return window.fetchOnce("./data/shellfish.json").catch(function () { return null; });
    return Promise.resolve(null);
  }
  function onBeachReconnect() {
    if (beachReconnectPending) return;
    beachReconnectPending = true;
    Promise.resolve().then(function () { beachReconnectPending = false; });
    var current = pruneBeachCards();
    if (!current.length) return;
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) {
      for (var i = 0; i < current.length; i++) applyBeachBiotoxin(current[i], null);
      return;
    }
    fetchShellfishMeta(true).then(function (feed) {
      var list = pruneBeachCards();
      for (var j = 0; j < list.length; j++) applyBeachBiotoxin(list[j], feed);
    }).catch(function () {});
  }
  function ensureBeachLifecycleWired() {
    if (beachLifecycleWired) return;
    beachLifecycleWired = true;
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("online", onBeachReconnect);
      window.addEventListener("salish:online", onBeachReconnect);
      window.addEventListener("pageshow", onBeachReconnect);
      window.addEventListener("offline", function () {
        var list = pruneBeachCards();
        for (var i = 0; i < list.length; i++) applyBeachBiotoxin(list[i], null);
      });
    }
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", function () {
        var visible = document.visibilityState ? document.visibilityState === "visible" : !document.hidden;
        if (visible) onBeachReconnect();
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
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    for (var i = 0; i < current.length; i++) {
      if (current[i].state === "unavailable" || (includePending && current[i].state === "pending")) {
        current[i].requestWind();
      }
    }
  }
  function ensureWindLifecycleWired() {
    if (windLifecycleWired) return;
    windLifecycleWired = true;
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

  // ---- Hydrate SalishTap Marine Area tag, live NWS wind (Slot 2 NOW), & WDFW creel (Slot 5 + Sources) ----
  function hydrateLive(cardEl, root, spec, placeId, token) {
    function isStillCurrent() {
      return !!(
        cardEl.isConnected &&
        root.isConnected &&
        cardEl.contains(root) &&
        cardEl.getAttribute("data-rb-token") === token &&
        cardEl.getAttribute("data-rb-place-id") === placeId &&
        root.getAttribute("data-rb-token") === token &&
        root.getAttribute("data-rb-place-id") === placeId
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
    // A regional file timestamp is useful provenance, never proof that this
    // parcel is covered by the zone or that any species is safe to collect.
    if (spec.kind === "beach" && (window.fetchOnce || typeof fetch === "function")) {
      var status = root.querySelector("[data-rb-biotoxin]");
      if (status) {
        var beachBinding = { root: root, statusEl: status, isStillCurrent: isStillCurrent };
        activeBeachCards = pruneBeachCards().filter(function (b) { return b.root !== root; });
        activeBeachCards.push(beachBinding);
        ensureBeachLifecycleWired();
        fetchShellfishMeta(false).then(function (feed) {
          applyBeachBiotoxin(beachBinding, feed);
        }).catch(function () {});
      }
    }
    // Live NWS wind -> Slot 2 NOW (keep <= 2 lines total); drop stale response if open card changed
    if (window.SalishWeather && window.SalishWeather.hours) {
      var windReqSeq = 0;
      var windBinding = { root: root, state: "pending", isStillCurrent: isStillCurrent, requestWind: null };
      function isNewestWindReq(reqSeq) {
        return isStillCurrent() && reqSeq === windReqSeq && root._rbWindReqSeq === reqSeq;
      }
      function writeWindRow(text, state) {
        var ul = root.querySelector("[data-rb-now]"), sec = root.querySelector('[data-slot="now"]');
        if (!ul || !sec) return false;
        var li = ul.querySelector("[data-rb-wind]");
        var isNew = !li;
        if (isNew) {
          if (ul.children.length >= 2) return false;
          li = document.createElement("li");
          li.setAttribute("data-rb-wind", "1");
        }
        li.setAttribute("data-rb-wind-state", state);
        li.textContent = text;
        if (isNew) ul.appendChild(li);
        sec.hidden = false;
        windBinding.state = state;
        return true;
      }
      function showWindUnavailable(reqSeq) {
        if (!isNewestWindReq(reqSeq)) return;
        writeWindRow("Forecast unavailable", "unavailable");
      }
      function requestWind() {
        if (!isStillCurrent() || !(window.SalishWeather && window.SalishWeather.hours)) return;
        var reqSeq = ++windReqSeq;
        root._rbWindReqSeq = reqSeq;
        windBinding.state = "pending";
        var req;
        try {
          req = Promise.resolve(window.SalishWeather.hours(lat, lon));
        } catch (err) {
          req = Promise.reject(err);
        }
        req.then(function (r) {
          if (!isNewestWindReq(reqSeq)) return;
          var nowMs = window.SalishTime ? window.SalishTime.now() : Date.now();
          var hours = r && Array.isArray(r.hours) ? r.hours : [];
          var hr = hours.filter(function (x) {
            return x && Number.isFinite(x.t) && Math.abs(x.t - nowMs) <= 90 * 60000 &&
              typeof x.kt === "number" && Number.isFinite(x.kt) && x.kt >= 0;
          }).sort(function (a, b) { return Math.abs(a.t - nowMs) - Math.abs(b.t - nowMs); })[0];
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
          var text = "Wind " + dir + kt + " kt (NWS fcst)" + gust + " · " + ptTime(hr.t) + saved;
          if (writeWindRow(text, saved ? "saved" : "ok")) {
            appendSource(root, "NWS point wind forecast", "https://forecast.weather.gov/MapClick.php?lat=" + lat.toFixed(4) + "&lon=" + lon.toFixed(4));
          }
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
    // Live WDFW creel (within 12 months) -> Slot 5 STOCKED / CREEL; drop stale response if open card changed
    if (spec.kind !== "beach" && !isInland(spec.kind) && window.SalishReports && window.SalishReports.ready && !spec.stockedCreel) {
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
    if (spec.kind === "hole") root._rbCurrentStation = spec.currentStation;
    var placeId = String(spec.id || ((spec.kind || "place") + ":" + (spec.name || "")));
    var token = String(++HYDRATE_SEQ);
    root.setAttribute("data-rb-place-id", placeId);
    root.setAttribute("data-rb-token", token);
    cardEl.setAttribute("data-rb-place-id", placeId);
    cardEl.setAttribute("data-rb-token", token);
    var fb = root.querySelector("[data-rb-fb]");
    function flash(msg) {
      if (!fb) return;
      fb.textContent = msg;
      fb.hidden = false;
      clearTimeout(fb._t);
      fb._t = setTimeout(function () { fb.hidden = true; }, 2600);
    }
    root.addEventListener("click", function (e) {
      var station = e.target.closest("[data-rb-station] [data-tap-station]");
      if (station) {
        // A prediction may expire between the minute tick and a station tap.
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
        var added = toggleWaypoint(spec);
        wp.classList.toggle("on", added);
        wp.setAttribute("aria-pressed", String(added));
        wp.textContent = added ? "✓ Waypoint" : "+ Waypoint";
        flash(added ? "Waypoint saved" : "Waypoint removed");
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
        var txt = ddmBtn.getAttribute("data-rb-ddm");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { flash("Copied " + txt); }).catch(function () { flash(txt); });
        } else {
          flash(txt);
        }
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
        var box = document.querySelector('input[data-layer="bands"]');
        if (box && !box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); }
        window.SalishDepth.setVisible(true);
        window.SalishDepth.highlight(parts[0], parts[1]);
        bandBtn.textContent = "✓ " + parts[0] + "–" + parts[1] + " ft on map";
      }
    });
    hydrateLive(cardEl, root, spec, placeId, token);
    if (typeof spec.onWire === "function") spec.onWire(cardEl);
  }

  function open(spec, lngLat, opts) {
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard(render(spec), lngLat, opts);
    var cardEl = document.getElementById("card");
    if (cardEl) wire(cardEl, spec);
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
    wire: wire,
    sourceTag: sourceTag,
    formatDDM: formatDDM,
    depthPlateSVG: depthPlateSVG,
    tier1WordCount: tier1WordCount,
    waypoints: loadWaypoints
  };
})();
