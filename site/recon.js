// SalishTides Recon Brief (DESIGN.md §25.1, §25.3, §25.4, §25.5):
// ONE shared 7-slot card for every tappable place: launches, piers, beaches,
// hotspots (and lakes when #44 merges).
//
// Slots (empty slots are completely hidden, never "N/A" or "Not listed"):
//   1. Header       name, area · depth/acres · access, answer-first line,
//                   optional credited photo, + Waypoint, Copy DDM
//   2. NOW          <= 2 lines of live measured data (NOAA tide/current, NWS wind)
//   3. FISH & USE   species pills, one sourced line each (shore-first on piers/beaches)
//   4. RECON        Blackboard Blueprint cross-section / ramp / contour plate + <= 3 facts
//   5. STOCKED/CREEL latest WDFW plant, trap, or creel with n (hidden if none in 12 mo)
//   6. WHEN & GO    sourced run months, pass badge, closure banner, official WDFW links only
//   7. Sources (N)  collapsed <details> listing every cited source + photo credit
//
// Exports window.SalishRecon = { render, open, wire, formatDDM, depthPlateSVG, tier1WordCount, waypoints }
(function () {
  "use strict";
  var WP_KEY = "st-waypoints";
  var HYDRATE_SEQ = 0;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WDFW_REGS = "https://wdfw.wa.gov/fishing/regulations";
  var WDFW_EMERG = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var WDFW_ACCESS = "https://wdfw.wa.gov/places-to-go/water-access-sites";
  var DOH_SHELL = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";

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
      var dir = v >= 0 ? pos : neg, total = Math.round(Math.abs(v) * 60000);
      var d = Math.floor(total / 60000), m = (total % 60000) / 1000;
      return d + "° " + m.toFixed(3) + "' " + dir;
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
  function hasWaypoint(id) {
    return loadWaypoints().some(function (w) { return w && w.id === id; });
  }
  function toggleWaypoint(spec) {
    var list = loadWaypoints(), id = spec.id || (spec.kind + ":" + spec.name);
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) { idx = i; break; }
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
    ".rb-head-hero{position:relative;height:140px;overflow:hidden;background:var(--st-board-bg,#0B0E13)}",
    ".rb-head-hero .img{position:absolute;inset:0;background-size:cover;background-position:center}",
    ".rb-head-hero .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(11,14,19,.18) 0%,rgba(15,22,34,.94) 100%)}",
    ".rb-head-hero .x{position:absolute;top:10px;right:10px;width:44px;height:44px;border-radius:50%;border:1px solid var(--st-chalk-guide);background:rgba(11,14,19,.78);color:var(--st-chalk-primary);font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center}",
    ".rb-head-hero .x:focus-visible,.rb-btn:focus-visible,.rb-pill:focus-visible,.rb-fold>summary:focus-visible,.rb-link:focus-visible{outline:2px solid var(--st-signal-active);outline-offset:2px}",
    ".rb-head-hero .rb-htitle{position:absolute;left:16px;right:64px;bottom:10px;color:var(--st-on-canvas)}",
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
    ".rb-specs{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-direction:column;gap:4px}",
    ".rb-specs li{font:500 14px/1.35 Inter,system-ui,sans-serif;color:var(--st-chalk-primary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".rb-thumb{max-height:112px;object-fit:contain}",
    ".rb-manual{margin-top:6px}",
    ".st-area-pill{position:fixed;top:calc(var(--wx-top,48px) + 50px);left:50%;transform:translateX(-50%);z-index:8;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 16px;border-radius:9999px;border:1px solid var(--st-border-interactive);background:var(--st-board-elevated);color:var(--st-chalk-primary);font:600 14px/1 Inter,system-ui,sans-serif;box-shadow:var(--lift);cursor:pointer;max-width:min(360px,calc(100vw - 24px))}",
    ".st-area-pill .st-area-lbl{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "@media (max-width:899px){.st-area-pill{top:auto;bottom:calc(var(--peek,88px) + 56px)}}",
    ".st-area-pill:hover{border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".rb-now li.warn{color:var(--st-signal-warn)}.rb-now li.active{color:var(--st-signal-active)}",
    ".rb-now .tap-link{font-size:14px;color:var(--st-signal-active)}",
    ".rb-pills{display:flex;flex-wrap:wrap;gap:6px;margin:0}",
    ".rb-pill{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border-radius:999px;border:1px solid var(--st-chalk-guide);background:transparent;color:var(--st-chalk-primary);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".rb-pill.now{border-color:var(--st-signal-active);color:var(--st-signal-active)}",
    ".rb-pill.static{cursor:default}",
    ".rb-plate{display:block;width:100%;height:auto;margin:0 0 8px;border:1px solid var(--st-chalk-line);border-radius:12px;background:var(--st-board-elevated)}",
    ".rb-plate text{font:600 12px/1 Inter,system-ui,sans-serif;fill:#F1F5F9;font-variant-numeric:tabular-nums}",
    ".rb-plate .pmuted{fill:#94A3B8}",
    ".rb-plate .psig{fill:#22D3EE}.rb-plate .pwarn{fill:#F59E0B}",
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
      if (p.length > 42) return false;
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
    if (typeof ln === "object" && ln && ln.stationId && ln.stationName) {
      var btn = '<button type="button" class="tap-link" data-tap-station="' + esc(ln.stationId) +
        '" aria-label="Open ' + esc(ln.stationName) + ' current station">' + esc(ln.stationName) + "</button>";
      var idx = txt.indexOf(ln.stationName);
      if (idx >= 0) {
        var before = txt.slice(0, idx);
        var after = txt.slice(idx + ln.stationName.length);
        var html = (!before.trim() && !after.trim()) ? (btn + " current station") : (esc(before) + btn + esc(after));
        return "<li" + cls + ">" + html + "</li>";
      }
      return "<li" + cls + ">" + (txt ? esc(txt) + " · " : "") + btn + " current station</li>";
    }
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

  // ---- Main 7-slot renderer ----
  function render(spec) {
    var kind = spec.kind || "place";
    var kindLabel = spec.kindLabel || ({ launch: "Launch", pier: "Pier", beach: "Beach", hole: "Hole", lake: "Lake", river: "River" }[kind] || "Place");
    var hasWp = hasWaypoint(spec.id || (kind + ":" + spec.name));
    var ddm = formatDDM(+spec.lat, +spec.lon);

    // Slot 1: Header (name, area · depth/acres · access, answer-first line, + Waypoint, Copy DDM)
    var heroBg = spec.heroUrl ? "background-image:url('" + esc(spec.heroUrl) + "')" : "";
    var header = '<div class="rb-head-hero"><div class="img" style="' + heroBg + '">' + (spec.heroSvg || "") + '</div><div class="shade"></div>' +
      '<button type="button" class="x" aria-label="Close">×</button>' +
      '<div class="rb-htitle"><span class="rb-kind ' + esc(kind) + '">' + esc(kindLabel) + "</span><h3>" + esc(spec.name) + "</h3></div></div>";

    var dirUrl = window.SalishTap && window.SalishTap.directionsUrl
      ? window.SalishTap.directionsUrl(+spec.lat, +spec.lon)
      : "https://www.google.com/maps/dir/?api=1&destination=" + (+spec.lat).toFixed(6) + "," + (+spec.lon).toFixed(6);
    var dirBtn = (kind === "launch" || kind === "pier" || kind === "beach" || kind === "lake") && isFinite(+spec.lat) && isFinite(+spec.lon)
      ? '<a class="rb-btn go" href="' + esc(dirUrl) + '" target="_blank" rel="noopener noreferrer">Directions ↗</a>'
      : "";
    var metaHtml = renderMetaHTML(spec);
    var answer = firstTimerAnswer(spec);
    var tier1 = '<div class="rb-tier1" data-recon-tier1>' +
      (metaHtml ? '<p class="rb-meta">' + metaHtml + "</p>" : "") +
      ((answer || kind === "hole") ? '<p class="rb-answer' + (spec.answerTone ? " " + esc(spec.answerTone) : "") + '" data-rb-answer>' + esc(answer) + "</p>" : "") +
      '<div class="rb-acts">' +
        '<button type="button" class="rb-btn' + (hasWp ? " on" : "") + '" data-rb-wp="1" aria-pressed="' + hasWp + '">' + (hasWp ? "✓ Waypoint" : "+ Waypoint") + "</button>" +
        (ddm ? '<button type="button" class="rb-btn" data-rb-ddm="' + esc(ddm) + '" aria-label="Copy coordinates ' + esc(ddm) + '">Copy location</button>' : "") +
        dirBtn +
      "</div>" +
      '<p class="rb-fb" data-rb-fb role="status" hidden></p>';

    // Slot 2: SPOT SPECS (AO-036 §2(1): entry-mode row order, <= 6 single-line rows, <= 55 words, 1 schematic thumbnail, Field Book §X.Y link)
    var nowLines = (spec.nowLines || []).filter(Boolean).slice(0, 2);
    var recon = spec.recon || null;
    var plateSvg = recon && recon.plate ? depthPlateSVG(recon.plate).replace('class="rb-plate"', 'class="rb-plate rb-thumb"') : "";
    var isSeasons = document.documentElement.getAttribute("data-st-view") === "seasons" || /[?&]view=seasons\b/.test(location.search);
    var isCoast = /^[1-7]\b/.test(String(spec.marineArea || "").trim());
    var manualRef = kind === "river"
      ? { sec: "§3.0", href: "./book.html?from_map=1#ch-rivers" }
      : kind === "lake"
        ? { sec: "§4.0", href: "./book.html?from_map=1#ch-lakes" }
        : isCoast
          ? { sec: "§2.0", href: "./book.html?from_map=1#ch-coast" }
          : { sec: "§1.0", href: "./book.html?from_map=1#ch-salt" };
    var firstNow = nowLines.length ? (typeof nowLines[0] === "string" ? nowLines[0] : String(nowLines[0].text || nowLines[0].label || "")) : "";
    var rRule = spec.marineArea ? { text: "Rules: Marine Area " + String(spec.marineArea) + " (check WDFW)" } : null;
    var rWater = firstNow ? { text: "Water: " + firstNow } : null;
    var rWind = spec.windSummary
      ? { text: "Wind: " + String(spec.windSummary), isWind: true }
      : (isFinite(+spec.lat) && isFinite(+spec.lon) ? { windSlot: true } : null);
    var rStruct = recon && recon.band ? { text: "Run & structure: " + recon.band[0] + "–" + recon.band[1] + " ft MLLW" } : null;
    var rSetup = spec.fish && spec.fish.rigs && spec.fish.rigs.length ? { text: "Setup: " + String(spec.fish.rigs[0]).replace(/-/g, " ") } : null;
    var accParts = [spec.when && spec.when.passBadge ? String(spec.when.passBadge) : "", spec.stockedCreel && spec.stockedCreel.summary ? String(spec.stockedCreel.summary) : ""].filter(Boolean);
    var rAccess = accParts.length ? { text: "Access & survey: " + accParts.join(" · ") } : null;
    var specRows = (isSeasons ? [rRule, rStruct, rSetup, rWater, rWind, rAccess] : [rRule, rWater, rWind, rStruct, rSetup, rAccess]).filter(Boolean);
    if (!specRows.length && answer) specRows.push({ text: answer });
    var wordsLeft = 55, cappedRows = [];
    specRows.slice(0, 6).forEach(function (row) {
      if (row.windSlot) { cappedRows.push(row); return; }
      if (wordsLeft <= 0) return;
      var ws = String(row.text).trim().split(/\s+/).filter(Boolean);
      if (!ws.length) return;
      var take = ws.slice(0, wordsLeft);
      wordsLeft -= take.length;
      cappedRows.push({ text: take.join(" ") + (take.length < ws.length ? "…" : ""), isWind: !!row.isWind });
    });
    var hasVisibleSpec = cappedRows.some(function (r) { return !r.windSlot; });
    var specsHtml = cappedRows.length
      ? '<ul class="rb-specs" data-spot-specs data-entry-mode="' + (isSeasons ? "seasons" : "live") + '" data-rb-words-left="' + wordsLeft + '"' + (hasVisibleSpec ? "" : " hidden") + '>' +
        cappedRows.map(function (r) {
          if (r.windSlot) return "<li data-rb-wind-slot hidden></li>";
          return '<li' + (r.isWind ? ' data-rb-wind="1"' : "") + ">" + esc(r.text) + "</li>";
        }).join("") + "</ul>"
      : "";
    var manualHtml = '<div class="rb-links"><a class="rb-link rb-manual" href="' + manualRef.href + '">Field Book ' + manualRef.sec + " ▸</a></div>";
    var extraNow = nowLines.slice(1);
    var slotNow = '<section class="rb-slot" data-slot="now" data-spot-specs-slot>' +
      '<p class="rb-tag">SPOT SPECS</p>' +
      specsHtml + plateSvg + manualHtml +
      '<ul class="rb-now" data-rb-now' + (extraNow.length ? "" : " hidden") + '>' + extraNow.map(renderNowItem).join("") + "</ul></section>";
    tier1 += slotNow + "</div>";

    // Slot 3: FISH & USE (species pills, one sourced line each in Tier 2, shore-first on piers/beaches)
    var fish = spec.fish || null;
    var slotFish = "";
    if (fish && ((fish.species && fish.species.length) || (fish.lines && fish.lines.length) || (fish.rigs && fish.rigs.length))) {
      var shoreTag = (kind === "pier" || kind === "beach") ? "<span>Shore-first</span>" : "";
      var pillsHtml = fish.species && fish.species.length
        ? '<div class="rb-pills">' + fish.species.slice(0, 8).map(function (sp) {
          var sid = speciesIdFromLabel(sp.label);
          var interactive = !!(sid || sp.rigId || sp.runId || sp.waterSp);
          var cls = "rb-pill" + (sp.inSeason ? " now" : "") + (interactive ? "" : " static");
          if (!interactive) return '<span class="' + cls + '">' + esc(sp.label) + "</span>";
          return '<button type="button" class="' + cls + '" aria-label="' + esc(sid ? "Open " + sp.label + " Fish guide" : sp.label) + '"' +
            (sid ? ' data-tap-species="' + esc(sid) + '"' : "") +
            (sp.runId ? ' data-rb-run="' + esc(sp.runId) + '"' : "") +
            (sp.rigId ? ' data-rb-rig="' + esc(sp.rigId) + '"' : "") +
            ">" + esc(sp.label) + "</button>";
        }).join("") + "</div>"
        : "";
      var fishDetails = "";
      if (fish.lines && fish.lines.length) fishDetails += renderList(fish.lines);
      if (fish.rigs && fish.rigs.length) {
        fishDetails += '<div class="rb-pills" style="margin:6px 0 8px">' + fish.rigs.map(function (r) {
          var lbl = r.replace(/-/g, " ");
          return '<button type="button" class="rb-pill" data-rb-rig="' + esc(r) + '" aria-label="Open rig ' + esc(lbl) + '">' + esc(lbl) + "</button>";
        }).join("") + "</div>";
      }
      slotFish = '<section class="rb-slot" data-slot="fish">' +
        '<p class="rb-tag">FISH &amp; USE' + shoreTag + "</p>" +
        pillsHtml +
        (fishDetails ? renderFold(fish.foldLabel ? String(fish.foldLabel).replace(/^Species & rigs/i, "How to fish it") : "How to fish it", fishDetails, false) : "") +
        "</section>";
    }

    // Slot 4: SPOT DETAILS (<= 3 sourced facts + optional photo/playbook in Tier 2; schematic thumbnail lives in Spot Specs)
    var slotRecon = "";
    if (recon && ((recon.facts && recon.facts.length) || recon.playbookHtml || recon.photo || (recon.subHoles && recon.subHoles.length))) {
      var reconFolds = "";
      if (recon.facts && recon.facts.length) {
        reconFolds += renderFold("Place notes (" + Math.min(recon.facts.length, 3) + ")", renderList(recon.facts.slice(0, 3)), false);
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
      slotRecon = '<section class="rb-slot" data-slot="recon">' +
        '<p class="rb-tag">NOTES</p>' + reconFolds + "</section>";
    }

    // Slot 5: STOCKED / CREEL (latest plant, trap, or creel with n; hidden if none in 12 months)
    var stCr = spec.stockedCreel || null;
    var slotStocked = '<section class="rb-slot" data-slot="stocked"' + (stCr && stCr.summary ? "" : " hidden") + ">" +
      '<p class="rb-tag">STOCKED / CREEL</p>' +
      '<p class="rb-creel" data-rb-creel>' + (stCr && stCr.summary ? esc(stCr.summary) : "") + "</p>" +
      (stCr && stCr.detailsHtml ? renderFold(stCr.foldLabel || "Recent samples", stCr.detailsHtml, false) : "") +
      "</section>";

    // Slot 6: WHEN & GO (sourced run months, pass badge, closure banner, WDFW links only)
    var when = spec.when || {};
    var links = wdfwLinksFor(spec.marineArea, kind, when.links);
    var banner = when.banner;
    var bannerRepeatsCheck = !!(banner && !banner.closed && answer && /check/i.test(answer) && /check|verify/i.test((banner.title || "") + " " + (banner.text || "")));
    var bannerHtml = banner && !bannerRepeatsCheck
      ? '<div class="rb-banner' + (banner.closed ? " closed" : "") + '" role="status"><b>' + esc(banner.title) + "</b>" + esc(banner.text) + "</div>"
      : "";
    var whenFolds = "";
    if (when.calendarHtml) whenFolds += renderFold("Run months", when.calendarHtml, false);
    if (when.facilities && when.facilities.length) whenFolds += renderFold("Parking & facilities", renderList(when.facilities), false);
    if (when.hazards && when.hazards.length) whenFolds += renderFold("Hazards (" + when.hazards.length + ")", renderList(when.hazards), false);
    var linksHtml = links.length
      ? '<div class="rb-links">' + links.map(function (l) {
        return '<a class="rb-link" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + " ↗</a>";
      }).join("") + "</div>"
      : "";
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
    return '<div class="rb-card" aria-label="Spot Specs" data-recon-brief="' + esc(kind) + '" data-rb-place-id="' + esc(placeId) + '">' + header +
      '<div class="rb-body">' + tier1 + slotFish + slotRecon + slotStocked + slotWhen + slotSources + safety + "</div></div>";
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
    var lat = +spec.lat, lon = +spec.lon;
    if (!isFinite(lat) || !isFinite(lon)) return;
    // Live NWS wind -> Slot 2 NOW (keep <= 2 lines total); drop stale response if open card changed
    if (window.SalishWeather && window.SalishWeather.hours) {
      window.SalishWeather.hours(lat, lon).then(function (r) {
        if (!isStillCurrent()) return;
        var nowMs = window.SalishTime ? window.SalishTime.now() : Date.now();
        var hr = (r && r.hours || []).filter(function (x) { return Math.abs(x.t - nowMs) <= 90 * 60000; })
          .sort(function (a, b) { return Math.abs(a.t - nowMs) - Math.abs(b.t - nowMs); })[0];
        if (!hr || hr.kt == null) return;
        if (r && r.degraded && !r.asOf) return;
        var ul = root.querySelector("[data-rb-now]"), sec = root.querySelector('[data-slot="now"]');
        if (!sec || root.querySelector("[data-rb-wind]")) return;
        var dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
        var dir = hr.dir != null ? dirs[Math.round(hr.dir / 22.5) % 16] + " " : "";
        var windBody = dir + hr.kt + " kt" + (hr.gust != null ? ", gusts " + hr.gust + " kt" : "") + " · " + ptTime(hr.t) + (r && r.degraded && r.asOf ? " (saved " + r.asOf + ")" : "");
        var windSlot = root.querySelector("[data-rb-wind-slot]");
        var specsUl = root.querySelector("[data-spot-specs]");
        if (windSlot) {
          var budget = specsUl && specsUl.getAttribute("data-rb-words-left") != null ? +specsUl.getAttribute("data-rb-words-left") : 55;
          if (budget <= 0) return;
          var ws = ("Wind: " + windBody).trim().split(/\s+/).filter(Boolean);
          var take = ws.slice(0, budget);
          windSlot.textContent = take.join(" ") + (take.length < ws.length ? "…" : "");
          windSlot.setAttribute("data-rb-wind", "1");
          windSlot.hidden = false;
          if (specsUl) specsUl.hidden = false;
          sec.hidden = false;
        } else {
          if (!ul || ul.children.length >= 2) return;
          var li = document.createElement("li");
          li.setAttribute("data-rb-wind", "1");
          li.textContent = "Wind " + windBody;
          ul.appendChild(li);
          ul.hidden = false;
          sec.hidden = false;
        }
        appendSource(root, "NWS point wind forecast", "https://forecast.weather.gov/MapClick.php?lat=" + lat.toFixed(4) + "&lon=" + lon.toFixed(4));
      }).catch(function () {});
    }
    // Live WDFW creel (within 12 months) -> Slot 5 STOCKED / CREEL; drop stale response if open card changed
    if (window.SalishReports && window.SalishReports.ready && !spec.stockedCreel) {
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

  var lastOpenPos = null, lastOpenSpotId = "", areaPill = null, areaTarget = null;
  function haversineKm(a, b) {
    var R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLon = (b.lon - a.lon) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }
  function updateAreaPill(map) {
    if (!map || !areaPill) return;
    if (map.getZoom() < 10.5) { areaPill.hidden = true; return; }
    var card = document.getElementById("card"), isOpen = !!(card && !card.hidden);
    if (isOpen && (!card.querySelector("[data-recon-brief]") || !lastOpenPos)) { areaPill.hidden = true; return; }
    var list = window.SalishHotspots && typeof window.SalishHotspots.list === "function" ? window.SalishHotspots.list() : [];
    var c = map.getCenter(), best = null, bestKm = 25; // Master Design <=25 km station/spot cap
    for (var i = 0; i < list.length; i++) {
      var s = list[i]; if (!s || !s.spot_id || !isFinite(+s.lat) || !isFinite(+s.lon)) continue;
      if (isOpen && String(s.spot_id) === lastOpenSpotId) continue;
      var d = haversineKm({ lat: c.lat, lon: c.lng }, { lat: +s.lat, lon: +s.lon });
      if (d < bestKm) { bestKm = d; best = s; }
    }
    if (!best) { areaPill.hidden = true; return; }
    if (isOpen && haversineKm({ lat: c.lat, lon: c.lng }, lastOpenPos) <= 3) { areaPill.hidden = true; return; }
    areaTarget = best;
    var suffix = best.marine_area ? " · MA " + String(best.marine_area).replace(/^MA\s*/i, "") : "";
    areaPill.innerHTML = '<span class="st-area-lbl">' + esc((isOpen ? "Use this area: " : "Inspect ") + best.name + suffix + " ▸") + "</span>";
    areaPill.hidden = false;
  }
  function mountAreaPill() {
    if (areaPill || !window.SalishMap) return;
    areaPill = document.createElement("button");
    areaPill.id = "stAreaPill"; areaPill.type = "button"; areaPill.className = "st-area-pill"; areaPill.hidden = true;
    areaPill.addEventListener("click", function () {
      if (areaTarget && areaTarget.spot_id && window.SalishHotspots && window.SalishHotspots.open) window.SalishHotspots.open(areaTarget.spot_id);
      areaPill.hidden = true;
    });
    document.body.appendChild(areaPill);
    window.SalishMap.on("moveend", function () { updateAreaPill(window.SalishMap); });
  }
  if (window.SalishReady) mountAreaPill(); else if (typeof window.addEventListener === "function") window.addEventListener("salish:ready", mountAreaPill);

  function open(spec, lngLat) {
    if (!window.SalishOpenCard) return;
    lastOpenPos = isFinite(+spec.lat) && isFinite(+spec.lon) ? { lat: +spec.lat, lon: +spec.lon } : null;
    lastOpenSpotId = String(spec.id || "").replace(/^hole:/, "");
    if (areaPill) areaPill.hidden = true;
    window.SalishOpenCard(render(spec), lngLat);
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
    open: open,
    wire: wire,
    sourceTag: sourceTag,
    formatDDM: formatDDM,
    depthPlateSVG: depthPlateSVG,
    tier1WordCount: tier1WordCount,
    waypoints: loadWaypoints
  };
})();
