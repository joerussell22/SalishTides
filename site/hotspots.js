// SalishTides hotspots & named holes (data/hotspots/*.json -> ./data/hotspots.json,
// built by scripts/build_hotspots.py; schema in data/hotspots/SCHEMA.md).
//
// Map surface (DESIGN.md "Map surface rules"): one Layers toggle under Places,
// OFF by default and remembered on this device. When on: small monochrome pins,
// clustered when zoomed out, no labels or badges on the water. Sub-holes show as
// small rings only from zoom 11.5, and every hole's area as a faint outline from
// zoom 11 (no fill, no labels). A hole is an AREA, not a dot: its footprint (traced
// from BlueTopo depths or NOAA ENC depth areas inside the extent its sources give,
// or a dashed "approximate area") is drawn when its card opens, the map fits to it,
// and it goes away with the card.
//
// Card (via window.SalishOpenCard): name, a one-line tide status ("In phase now",
// "Slack in 25 min", "Off-tide") worked out from the nearest NOAA current
// station (window.SalishPredictions + window.SalishCurrentState, at
// SalishTime.now()) and the hole's prime tide phase, a short summary, and two
// quiet buttons: "Hole details ▾" (the full playbook, built only when tapped) and
// "Send to my boat" (GPX 1.1 waypoint, planning only).
//
// Search: registers a provider with window.SalishSearch (discover.js) so local
// nicknames ("Shipwreck", "Tin Shed", "Possession East Bar") find the hole.
// API: window.SalishHotspots.open(spotId) · .list() · .setVisible(on)
(function () {
  "use strict";
  var URL_DATA = "./data/hotspots.json", KEY = "st-hotspots";
  var SRC = "hs-pts", SUB = "hs-sub", SEL = "hs-sel", AREA = "hs-areas";
  var HIT = ["hs-cl", "hs-hit", "hs-sub-hit"];
  var NM = 1852, HOUR = 3600000, SLACK_SOON = 45 * 60000;
  var data = null, loading = null, byId = {}, map = null, layersAdded = false;
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var SPECIES = { chinook: "Chinook", coho: "Coho", pink: "Pink", chum: "Chum", sockeye: "Sockeye", halibut: "Halibut", lingcod: "Lingcod", rockfish: "Rockfish", flatfish: "Flatfish", squid: "Squid" };
  var STRUCT = { bank: "Bank", shelf: "Shelf", headland_eddy: "Point and back eddy", gravel_bar: "Gravel bar", drop_off: "Drop-off", reef: "Reef", corridor: "Corridor", ridge: "Ridge", rock_pile: "Rock pile" };
  var STATUS = { official: "Official data", cited_local_guide: "Cited local guide", forum_tip_unverified: "Forum tip, unverified" };
  var VESSEL = { shore: "Shore or pier", small_boat: "Small boat", sound_18ft: "18 ft+ boat", offshore: "Offshore boat" };
  var COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function viewing() { return !!(window.SalishTime && !window.SalishTime.live()); }
  function norm(s) { return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
  function pt(t) { return window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(typeof t === "number" ? t : Date.parse(t)) : new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }); }
  function inWords(ms) { var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? h + " h " + (m % 60) + " min" : m + " min"; }
  function phone() { return window.innerWidth < 900; }

  // ---------- styles (kept here so app.css stays untouched) ----------
  var css = document.createElement("style");
  css.textContent = [
    ".chip.hs{background:var(--st-board-pill,#EFE6D0);color:var(--st-ink-chalk,#1B2B27)}",
    ".hs-status{display:flex;align-items:center;gap:8px;margin:10px 0 4px;font-size:14px;font-weight:600}",
    ".hs-dot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--muted)}",
    ".hs-status.in .hs-dot{background:var(--st-accent-brass,#C9A441);box-shadow:0 0 0 4px rgba(201,164,65,.22)}",
    ".hs-status.soon .hs-dot{background:var(--st-amber-ink,#92400E);box-shadow:0 0 0 4px var(--st-amber-tint,rgba(146,64,14,.16))}",
    ".hs-status.off{color:var(--muted)}",
    ".hs-why{font-size:14px;color:var(--muted);margin:0 0 8px}",
    ".hs-sum{margin:8px 0 10px;line-height:1.45}",
    ".hs-alert{margin:8px 0;padding:10px 12px;border-radius:var(--st-radius-card,12px);border:1px solid var(--st-amber-ink,#92400E);background:var(--st-amber-tint,rgba(146,64,14,.14));font-size:14px;line-height:1.4}",
    ".hs-alert b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--st-amber-ink,#92400E);margin-bottom:2px}",
    ".hs-btns{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}",
    ".hs-btns button{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--st-border-interactive,rgba(27,43,39,.22));background:var(--st-board-pill,transparent);color:var(--text);font:600 14px/1 var(--st-font-sans,Inter,system-ui,sans-serif);cursor:pointer}",
    ".hs-btns button:focus-visible,.hs-chips button:focus-visible{outline:2px solid var(--st-focus-ring,var(--st-accent-brass,#C9A441));outline-offset:2px}",
    ".hs-btns button.go{background:var(--st-cta-bg,#12362F);border-color:var(--st-cta-bg,#12362F);color:var(--st-cta-ink,#F8F3E6)}",
    ".hs-ok{font-size:14px;color:var(--st-accent-brass-ink,#8A6A12);transition:opacity .4s}.hs-ok.gone{opacity:0}",
    ".hs-dos h4{margin:18px 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".hs-dos p,.hs-dos li{font-size:14px;line-height:1.45;margin:4px 0}",
    ".hs-dos ul{margin:0;padding-left:18px}",
    ".hs-play{display:grid;gap:8px}",
    ".hs-play div{padding:10px 12px;border-radius:var(--st-radius-card,12px);background:var(--st-board-pill,rgba(27,43,39,.05));border:1px solid var(--st-divider-passive,rgba(27,43,39,.12))}",
    ".hs-play div.now{border-color:var(--st-accent-brass,#C9A441);background:rgba(201,164,65,.10)}",
    ".hs-play b{display:block;font-size:14px;margin-bottom:2px}",
    ".hs-play .f b{color:var(--flood)}.hs-play .e b{color:var(--ebb)}.hs-play .s b{color:var(--text)}",
    ".hs-months{margin:0;font-size:14px;line-height:1.45;overflow-wrap:anywhere}",
    ".hs-months dt{margin:8px 0 2px;font-weight:700}.hs-months dd{margin:0}",
    ".hs-months .tap-link{min-height:44px}.hs-months [aria-current]{text-decoration:underline;text-underline-offset:3px}",
    ".hs-chips{display:flex;flex-wrap:wrap;gap:6px}",
    ".hs-chips button{min-height:44px;padding:0 12px;border-radius:999px;border:1px solid var(--st-border-interactive,rgba(27,43,39,.22));background:transparent;color:var(--text);font:500 14px/1 inherit;cursor:pointer}",
    ".hs-src{font-size:12px;color:var(--muted)}.hs-src a{color:var(--muted)}",
    ".hs-n{font-size:12px;color:var(--muted);vertical-align:super;margin-left:2px}",
    ".hs-tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--st-border-interactive,rgba(27,43,39,.2));color:var(--muted);margin-left:6px;vertical-align:1px}",
    ".hs-fine{font-size:12px;color:var(--muted);margin-top:14px}",
    ".hero .pin.hs-pin{background:var(--st-accent-brass,#C9A441);box-shadow:0 0 0 6px rgba(201,164,65,.32),0 0 0 14px rgba(201,164,65,.12)}"
  ].join("\n");
  document.head.appendChild(css);

  // ---------- data ----------
  function load() {
    if (data) return Promise.resolve(data);
    if (loading) return loading;
    loading = (window.fetchOnce ? window.fetchOnce(URL_DATA) : fetch(URL_DATA, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }))
      .then(function (d) {
        data = d; byId = {};
        (d.spots || []).forEach(function (s) {
          byId[s.spot_id] = s;
          (s.sub_holes || []).forEach(function (h) { h.__parent = s; byId[h.spot_id] = h; });
        });
        return d;
      });
    loading.catch(function () { loading = null; });
    return loading;
  }
  // A sub-hole inherits what it leaves out from its complex.
  function val(h, k) { return h[k] != null && !(Array.isArray(h[k]) && !h[k].length) ? h[k] : h.__parent ? h.__parent[k] : null; }
  function top(h) { return h.__parent || h; }

  // ---------- tide status ----------
  function stationEvents(id) {
    var p = window.SalishPredictions, st = p && p.currents && p.currents[id];
    return st && st.status === "ok" ? st.events || [] : null;
  }
  // When does the hole's prime phase next begin? (the slack before it)
  function nextStart(id, phase, now) {
    var ev = stationEvents(id) || [];
    for (var i = 0; i < ev.length; i++) {
      var t = Date.parse(ev[i].time_utc);
      if (t > now && ev[i].type === "slack" && ev[i].label === "before " + phase) return t;
    }
    return null;
  }
  function status(h) {
    var st = val(h, "nearest_current_station"), prime = val(h, "prime_tide_phase"), now = NOW();
    var out = { cls: "off", text: "", why: "" };
    if (!st) { out.text = "No current station nearby"; return out; }
    var s = window.SalishCurrentState ? window.SalishCurrentState(st.id, now) : null;
    var where = esc(st.spot || st.name) + " current station" + (st.distance_nm >= 0.05 ? ", " + st.distance_nm.toFixed(1) + " nm away" : "");
    if (!s) { out.text = window.SalishPredictions ? "No current prediction for this station" : "Loading the tide…"; out.why = where; return out; }
    if (s.phase === "none") { out.text = "No prediction loaded for this time"; out.why = where; return out; }
    if (s.unknown || !/^(flood|ebb|slack)$/.test(s.phase)) {
      out.text = "Current unknown for this time"; out.why = where; return out;
    }
    var slackIn = s.nextSlack ? Date.parse(s.nextSlack.time_utc) - now : null;
    var running = s.phase === "flood" ? "flooding" : s.phase === "ebb" ? "ebbing" : "in estimated weak current";
    out.why = "Now " + running + " at " + where + (st.distance_nm > 5 ? ". Far from the hole: treat times as a rough guide" : "") + ".";
    if (prime === "slack") {
      var turn = s.activeFishing || s.nextSlack;
      var span = turn && window.SalishSlack && window.SalishSlack.fishingWindow(turn);
      if (span && now >= span[0] && now <= span[1]) {
        out.cls = "in"; out.text = "In the slack fishing window · planning only";
      } else if (slackIn != null) {
        out.cls = slackIn <= 2 * HOUR ? "soon" : "off";
        out.text = "Predicted slack in " + inWords(slackIn) + " (" + pt(Date.parse(s.nextSlack.time_utc)) + ")";
      } else out.text = "No upcoming slack prediction";
      return out;
    }
    if (slackIn != null && slackIn <= SLACK_SOON) {
      out.cls = "soon"; out.text = "Slack in " + inWords(slackIn) + " · " + pt(Date.parse(s.nextSlack.time_utc)) + ", " + s.nextSlack.label;
      return out;
    }
    if (!prime) { out.text = "No tide side given for this hole"; return out; }
    if (prime === "either") {
      if (s.phase === "flood" || s.phase === "ebb") { out.cls = "in"; out.text = "In phase now · fishes on both tides"; }
      else out.text = "Estimated weak current";
      return out;
    }
    if (s.phase === prime) { out.cls = "in"; out.text = "In phase now · " + (prime === "flood" ? "flood" : "ebb") + " is this hole's tide"; return out; }
    var t = nextStart(st.id, prime, now);
    out.text = "Off-tide · best on the " + prime + (t ? ", which starts in " + inWords(t - now) + " (" + pt(t) + ")" : "");
    return out;
  }
  // Is anything on this hole's species calendar in season at the viewed time?
  function inSeason(h) {
    var cal = h.species_calendar && h.species_calendar.length ? h.species_calendar : h.__parent ? h.__parent.species_calendar : [];
    if (!cal || !cal.length) return null;
    var w = window.SalishTime ? window.SalishTime.pt(NOW()) : { m: new Date().getMonth() + 1, y: new Date().getFullYear() };
    return cal.some(function (c) {
      var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
      return c.months.indexOf(w.m) >= 0 && !(odd && w.y % 2 === 0);
    });
  }
  function statusHTML(h) {
    var s = status(h), season = inSeason(h), st = val(h, "nearest_current_station");
    if (season === false) {
      var mn = MONTH_NAMES[(window.SalishTime ? window.SalishTime.pt(NOW()).m : new Date().getMonth() + 1) - 1];
      if (s.cls === "in") s.text = s.text.replace("In phase now", "Tide fits");
      s.cls = "off";
      s.text += " · nothing on this hole's calendar for " + mn;
    }
    var stBtn = st && st.id && st.name
      ? ' · <button type="button" class="tap-link" data-tap-station="' + esc(st.id) + '" aria-label="Open ' + esc(st.name) + ' station card">' + esc(st.name) + " station ↗</button>"
      : "";
    return '<div class="hs-status ' + s.cls + '" role="status"><span class="hs-dot" aria-hidden="true"></span><span>' + esc(s.text) + (viewing() ? " (viewed time)" : "") + "</span></div>" +
      (s.why || stBtn ? '<p class="hs-why">' + (s.why || "") + stBtn + "</p>" : "");
  }

  // ---------- card ----------
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var k = 1 / Math.cos(lat * Math.PI / 180), hw = 2400 * k, hh = 1200 * k;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }
  // Hero for a hole with an area: USGS imagery framed on the whole area, with the outline
  // drawn in an SVG inside the (animated) image layer so they move together.
  function merc(lon, lat) { return [lon * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137]; }
  function areaHero(h) {
    var p = top(h), list = [p].concat(p.sub_holes || []).filter(function (x) { return x.footprint && x.footprint.coordinates; });
    if (!h.footprint || !list.length) return null;
    var bx = holeBox(h), a = merc(bx[0], bx[1]), c = merc(bx[2], bx[3]);
    var cx = (a[0] + c[0]) / 2, cy = (a[1] + c[1]) / 2, hw = Math.max((c[0] - a[0]) / 2, (c[1] - a[1]), 600) * 1.3, hh = hw / 2;
    var box = [cx - hw, cy - hh, cx + hw, cy + hh];
    var url = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" + box.map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
    var px = function (ll) { var m = merc(ll[0], ll[1]); return ((m[0] - box[0]) / (2 * hw) * 800).toFixed(1) + " " + ((box[3] - m[1]) / (2 * hh) * 400).toFixed(1); };
    var paths = list.map(function (x) {
      var polys = x.footprint.type === "MultiPolygon" ? x.footprint.coordinates : [x.footprint.coordinates];
      var d = polys.map(function (poly) { return poly.map(function (ring) { return "M" + ring.map(px).join("L") + "Z"; }).join(""); }).join("");
      var on = x === h;
      return '<path d="' + d + '" fill="rgba(95,179,163,' + (on ? ".22" : ".08") + ')" stroke="#7FD1C1" stroke-opacity="' + (on ? ".95" : ".5") + '" stroke-width="' + (on ? 2.4 : 1.4) + '" fill-rule="evenodd" vector-effect="non-scaling-stroke"' + (x.footprint_method === "approximate" ? ' stroke-dasharray="6 5"' : "") + "/>";
    }).join("");
    var pin = px([h.lon, h.lat]).split(" ");
    return { url: url, svg: '<svg viewBox="0 0 800 400" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%" aria-hidden="true">' + paths +
      '<circle cx="' + pin[0] + '" cy="' + pin[1] + '" r="5" fill="#E8EDF2" stroke="#0F141A" stroke-width="1.5"/></svg>' };
  }
  function band(h) { var b = val(h, "prime_depth_band_ft_mllw"); return b && b.length === 2 ? b : null; }
  function bandText(b) { return b ? b[0] + "–" + b[1] + " ft" : ""; }
  function maName(h) {
    var m = val(h, "marine_area");
    if (!m) return "";
    var T = window.SalishTap;
    if (T && T.placeTagHTML) return T.placeTagHTML("Marine Area " + m, { marine_area: m });
    return esc("Marine Area " + m);
  }
  function refs(list, srcs) {
    if (!list || !list.length) return "";
    return ' <span class="hs-n">' + list.map(function (n) {
      return '<button type="button" class="tap-link" data-tap-src="' + esc(n) + '" aria-label="Jump to source ' + esc(n) + '">[' + esc(n) + "]</button>";
    }).join(" ") + "</span>";
  }
  function card(h) {
    var p = top(h), b = band(h), alert = h.border_alert || (h.__parent ? null : p.border_alert);
    var maHtml = maName(h);
    var subRest = [STRUCT[val(h, "structure_type")] || "", b ? bandText(b) + " MLLW" : ""].filter(Boolean).join(" · ");
    var subHtml = [maHtml, subRest ? esc(subRest) : ""].filter(Boolean).join(" · ");
    var sum = h.summary || (h.__parent ? "" : p.summary);
    var ah = areaHero(h);
    return '<div class="hero"><div class="img" style="background-image:url(\'' + (ah ? ah.url : heroURL(h.lat, h.lon)) + '\')">' + (ah ? ah.svg : "") + '</div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button>' + (ah ? "" : '<span class="pin hs-pin" aria-hidden="true"></span>') +
      '<div class="title"><span class="chip hs">' + (h.__parent ? "SUB-HOLE" : "HOLE") + "</span><h3>" + esc(h.name) + "</h3></div></div>" +
      '<div class="body">' +
      '<div class="sub">' + subHtml + (h.__parent ? " · part of " + esc(p.name) : "") + "</div>" +
      '<div class="hs-live">' + statusHTML(h) + "</div>" +
      (sum ? '<p class="hs-sum">' + esc(sum) + "</p>" : "") +
      (alert ? '<div class="hs-alert"><b>Area line</b>' + esc(alert.text) + "</div>" : "") +
      '<div class="hs-btns"><button type="button" class="hs-more" aria-expanded="false">Hole details ▾</button><button type="button" class="hs-gpx">Send to my boat</button><span class="hs-ok" hidden></span></div>' +
      '<div class="hs-dos" hidden></div>' +
      // Empty .sp: species.js skips its generic tabs (the dossier has this hole's species); weather.js slots in above it.
      '<div class="sp" hidden></div>' +
      '<p class="src">Planning only — not for navigation. ' + esc(STATUS[h.verification_status] || "") + ". Picture: USGS imagery.</p></div>";
  }

  function plan(k, label, cls, h, nowPhase) {
    var x = val(h, k);
    if (!x || !x.text) return "";
    var isNow = (k === "flood_plan" && nowPhase === "flood") || (k === "ebb_plan" && nowPhase === "ebb") || (k === "slack_plan" && nowPhase === "slack");
    return '<div class="' + cls + (isNow ? " now" : "") + '"><b>' + label + (isNow ? " · now" : "") + "</b>" + esc(x.text) + refs(x.src) + "</div>";
  }
  // Both the compact Recon Card and the legacy dossier use the same local months.
  function speciesMonths(list, interactive) {
    if (!list || !list.length) return "";
    var now = new Date(NOW());
    var pt = window.SalishTime ? window.SalishTime.pt(+now) : { m: now.getMonth() + 1, y: now.getFullYear() };
    var rows = list.map(function (c) {
      var label = esc(SPECIES[c.species] || c.species);
      var species = interactive ? '<button type="button" class="tap-link" data-tap-species="' + esc(c.species) + '" aria-label="Open ' + label + ' Fish guide">' + label + "</button>" : label;
      var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
      var months = MONTH_NAMES.map(function (name, i) {
        if (c.months.indexOf(i + 1) < 0) return "";
        var current = pt.m === i + 1 && !(odd && pt.y % 2 === 0);
        return current ? '<strong aria-current="true">' + name + "</strong>" : name;
      }).filter(Boolean);
      return "<dt>" + species + (odd ? " (odd years)" : "") + "</dt><dd>" + (months.join(", ") || "No months listed") + "</dd>";
    }).join("");
    return '<dl class="hs-months" aria-label="Typical months by species">' + rows + "</dl>";
  }
  function calendar(list) {
    if (!list || !list.length) return "";
    var notes = list.map(function (c) {
      var spLabel = SPECIES[c.species] || c.species;
      return '<li><button type="button" class="tap-link" data-tap-species="' + esc(c.species) + '" aria-label="Open ' + esc(spLabel) + ' Fish guide">' + esc(spLabel) + ":</button> " + esc(c.note || "") + refs(c.src) +
        (c.run && window.SalishRuns ? ' <button type="button" class="hs-run" data-run="' + esc(c.run) + '" style="background:none;border:0;color:var(--teal);font:inherit;cursor:pointer;padding:0">Run calendar</button>' : "") + "</li>";
    }).join("");
    return speciesMonths(list, true) + "<ul>" + notes + "</ul>";
  }
  function compass8(lat1, lon1, lat2, lon2) {
    var y = (lat2 - lat1), x = (lon2 - lon1) * Math.cos(lat1 * Math.PI / 180);
    var deg = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
    return COMPASS[Math.round(deg / 45) % 8];
  }
  function dossier(h) {
    var p = top(h), srcs = p.sources || [], b = band(h);
    var s = window.SalishCurrentState && val(h, "nearest_current_station") ? window.SalishCurrentState(val(h, "nearest_current_station").id, NOW()) : null;
    var nowPhase = s ? s.phase : null, out = "";
    var plays = plan("flood_plan", "Flood (incoming)", "f", h, nowPhase) + plan("ebb_plan", "Ebb (outgoing)", "e", h, nowPhase) + plan("slack_plan", "Slack and the turn", "s", h, nowPhase) +
      (val(h, "other_plans") || []).map(function (x) { return '<div class="s"><b>Also</b>' + esc(x.text) + refs(x.src) + "</div>"; }).join("");
    out += "<h4>Tide-by-tide playbook</h4>" + (plays ? '<div class="hs-play">' + plays + "</div>" : "<p>No cited source gives a tide plan for this hole yet.</p>");
    var tips = val(h, "tips") || [];
    if (tips.length) out += "<ul>" + tips.map(function (t) { return "<li>" + esc(t.text) + refs(t.src) + (t.verification_status === "forum_tip_unverified" ? '<span class="hs-tag">forum tip, unverified</span>' : "") + "</li>"; }).join("") + "</ul>";

    out += "<h4>Depth</h4>";
    if (b) out += "<p><b>" + esc(bandText(b)) + "</b> below MLLW. " + esc(val(h, "depth_source") || "") + "</p>";
    var fd = val(h, "fish_depth_note");
    if (fd) out += "<p>" + esc(fd) + refs(val(h, "fish_depth_src")) + "</p>";
    var bot = val(h, "bottom_composition");
    if (bot) out += "<p>Bottom: " + esc(bot) + (val(h, "bottom_source") ? " (" + esc(val(h, "bottom_source")) + ")" : "") + "</p>";
    if (b && window.SalishDepth) out += '<div class="hs-btns"><button type="button" class="hs-band">Show ' + esc(bandText(b)) + " on the map</button></div>";

    var cal = h.species_calendar && h.species_calendar.length ? h.species_calendar : h.__parent ? [] : p.species_calendar;
    if (cal && cal.length) out += "<h4>Species by month</h4>" + calendar(cal);

    var rigs = val(h, "rigs") || [], rn = val(h, "rig_notes");
    if (rigs.length || rn) {
      out += "<h4>Rigs</h4>" + (rn ? "<p>" + esc(rn.text) + refs(rn.src) + "</p>" : "");
      if (rigs.length && window.SalishRigs) out += '<div class="hs-chips">' + rigs.map(function (r) { return '<button type="button" class="hs-rig" data-rig="' + esc(r) + '">' + esc(r.replace(/-/g, " ")) + "</button>"; }).join("") + "</div>";
    }

    var subs = h.__parent ? [] : p.sub_holes || [];
    if (subs.length) out += "<h4>Sub-holes</h4><div class=\"hs-chips\">" + subs.map(function (x) { return '<button type="button" class="hs-go" data-id="' + esc(x.spot_id) + '">' + esc(x.name) + "</button>"; }).join("") + "</div>";
    var hops = (h.combo_hop_spot_ids || []).filter(function (id) { return byId[id]; });
    if (hops.length || p.combo_note) {
      out += "<h4>Tide-flip hop</h4>" + (p.combo_note && !h.__parent ? "<p>" + esc(p.combo_note) + "</p>" : "") +
        '<div class="hs-chips">' + hops.map(function (id) { return '<button type="button" class="hs-go" data-id="' + esc(id) + '">' + esc(byId[id].name) + "</button>"; }).join("") + "</div>";
    }
    if (h.__parent) out += '<div class="hs-chips" style="margin-top:12px"><button type="button" class="hs-go" data-id="' + esc(p.spot_id) + '">Whole complex: ' + esc(p.name) + "</button></div>";

    var L = p.nearest_launches || [], X = p.extra_launches || [];
    var dirLink = function (l) {
      if (typeof l.lat !== "number" || typeof l.lon !== "number") return "";
      var u = "https://www.google.com/maps/dir/?api=1&destination=" + l.lat.toFixed(6) + "," + l.lon.toFixed(6);
      return '<a class="tap-dir" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" aria-label="Directions to ' + esc(l.name) + '">Directions ↗</a>';
    };
    if (L.length || X.length) {
      out += "<h4>Launches</h4><ul>" + X.map(function (l) {
        return "<li><b>" + esc(l.name) + "</b>" + (l.nm != null ? " · " + l.nm.toFixed(1) + " nm " + compass8(p.lat, p.lon, l.lat, l.lon) : "") + (l.note ? ". " + esc(l.note) : "") + dirLink(l) + refs(l.src) + "</li>";
      }).join("") + L.map(function (l) {
        return "<li><b>" + esc(l.name) + "</b> · " + l.nm.toFixed(1) + " nm " + compass8(p.lat, p.lon, l.lat, l.lon) + (l.marine_area ? " (Area " + esc(l.marine_area) + ")" : "") + (l.notes ? ". " + esc(l.notes) : "") + dirLink(l) + "</li>";
      }).join("") + "</ul><p class=\"hs-src\">Straight-line distance, not a boating route. Our launch list covers Marine Areas 9–13 so far.</p>";
    }
    var vc = val(h, "vessel_class");
    if (vc) out += "<p class=\"hs-src\">Boat: " + esc(VESSEL[vc] || vc) + "</p>";

    var hz = val(h, "hazards") || [], al = h.border_alert || p.border_alert;
    if (hz.length || al) {
      out += "<h4>Hazards and lines</h4><ul>" + (al ? "<li>" + esc(al.text) + refs(al.src) + (al.distance_nm != null ? " (" + al.distance_nm.toFixed(1) + " nm from this spot)" : "") + "</li>" : "") +
        hz.map(function (x) { return "<li>" + esc(x.text) + refs(x.src) + "</li>"; }).join("") + "</ul>";
    }
    var sa = val(h, "shore_access");
    if (sa) out += "<h4>From shore</h4><p>" + esc(sa.text) + refs(sa.src) + "</p>";

    var cs = h.coord_source || {};
    out += "<h4>How we know</h4><p>" + esc(STATUS[h.verification_status] || h.verification_status) + ". " + esc(val(h, "verification_notes") || "") + "</p>" +
      "<p>Pin: " + esc(cs.detail || cs.method || "") + "</p>";
    var fs = h.footprint ? h.footprint_source : null;
    if (fs) out += "<p>Area on the map" + (h.footprint_area_km2 ? " (" + esc(h.footprint_area_km2) + " km²)" : "") + ": " + esc(fs) + "</p>";
    else if (h.approx_radius_nm) out += "<p>The dashed ring on the map marks an approximate area.</p>";
    var corr = h.__parent ? null : p.corrections;
    if (corr && corr.length) out += "<h4>What we corrected</h4><ul>" + corr.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul>";
    out += "<h4>Sources (" + srcs.length + ")</h4><ol class=\"hs-src\" style=\"padding-left:18px\">" + srcs.map(function (x) {
      var u = safeURL(x.url);
      var tag = window.SalishRecon && window.SalishRecon.sourceTag ? window.SalishRecon.sourceTag(x) : (x.kind === "forum" ? "Forum" : x.kind);
      return '<li value="' + esc(x.n) + '">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + " ↗</a>" : esc(x.title)) + " · " + esc(tag) + (x.as_of ? ", read " + esc(x.as_of) : "") + "</li>";
    }).join("") + "</ol>";
    out += '<p class="hs-fine">Planning only — not for navigation. Check WDFW rules for this Marine Area before you fish; seasons and limits change.</p>';
    return out;
  }

  function gpx(h) {
    var x = function (s) { return String(s).replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]; }); };
    var b = band(h), t = new Date().toISOString();
    var short = (h.local_aliases && h.local_aliases[0] && h.local_aliases[0].length <= 16 ? h.local_aliases[0] : h.name).slice(0, 16);
    var desc = h.name + (b ? " · " + bandText(b) + " MLLW" : "") + (val(h, "marine_area") ? " · " + maName(h) : "") + " · SalishTides. Planning only — not for navigation.";
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      "  <metadata><name>" + x(h.name) + "</name><desc>Planning only — not for navigation. Use your chart plotter.</desc><time>" + t + "</time></metadata>\n" +
      '  <wpt lat="' + h.lat.toFixed(6) + '" lon="' + h.lon.toFixed(6) + '">\n    <name>' + x(short) + "</name>\n    <desc>" + x(desc) + "</desc>\n    <sym>Fishing Area</sym>\n  </wpt>\n</gpx>\n";
    var blob = new Blob([doc], { type: "application/gpx+xml" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = (h.spot_id || "hole") + ".gpx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function wire(el, h) {
    el.querySelector(".hs-more").addEventListener("click", function (e) {
      var d = el.querySelector(".hs-dos"), btn = e.currentTarget;
      if (d.hidden && !d.innerHTML) d.innerHTML = dossier(h);
      d.hidden = !d.hidden;
      btn.setAttribute("aria-expanded", String(!d.hidden));
      btn.textContent = d.hidden ? "Hole details ▾" : "Hide details ▴";
      if (!d.hidden) setTimeout(function () { try { d.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (x) { /* old browser */ } }, 30);
    });
    el.querySelector(".hs-gpx").addEventListener("click", function () {
      gpx(h);
      var ok = el.querySelector(".hs-ok");
      ok.textContent = "✓ GPX saved · planning only";
      ok.hidden = false; ok.classList.remove("gone");
      clearTimeout(ok._t);
      ok._t = setTimeout(function () { ok.classList.add("gone"); setTimeout(function () { ok.hidden = true; }, 400); }, 2400);
    });
    el.querySelector(".hs-dos").addEventListener("click", function (e) {
      var t = e.target.closest("button");
      if (!t) return;
      if (t.classList.contains("hs-go")) open(t.getAttribute("data-id"));
      else if (t.classList.contains("hs-rig") && window.SalishRigs) window.SalishRigs.open({ id: t.getAttribute("data-rig") });
      else if (t.classList.contains("hs-run") && window.SalishRuns && window.SalishRuns.openRun) window.SalishRuns.openRun(t.getAttribute("data-run"));
      else if (t.classList.contains("hs-band") && window.SalishDepth) {
        var b = band(h), box = document.querySelector('input[data-layer="bands"]');
        if (box && !box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); }
        window.SalishDepth.setVisible(true);
        window.SalishDepth.highlight(b[0], b[1]);
        t.textContent = "✓ " + bandText(b) + " glowing on the map";
      }
    });
  }

  function reconSpec(h) {
    var p = top(h), b = band(h), alert = h.border_alert || (h.__parent ? null : p.border_alert);
    var area = val(h, "marine_area") || "";
    var struct = STRUCT[val(h, "structure_type")] || "";
    var meta = [area ? "MA " + area : "", b ? bandText(b) + " MLLW" : "", struct].filter(Boolean).join(" · ");
    // Only a station explicitly mapped to this site can supply a current prediction.
    // Do not apply a parent hole's station or distance to a different sub-hole.
    var stNear = h.nearest_current_station;
    var cal = h.species_calendar && h.species_calendar.length ? h.species_calendar : h.__parent ? [] : (p.species_calendar || []);
    var curM = window.SalishTime ? window.SalishTime.pt(NOW()).m : new Date().getMonth() + 1;
    var curY = window.SalishTime ? window.SalishTime.pt(NOW()).y : new Date().getFullYear();
    var fishSpec = null;
    var rigs = h.rigs || [];
    if (cal.length || rigs.length) {
      var spPills = cal.map(function (c) {
        var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
        var onNow = c.months.indexOf(curM) >= 0 && !(odd && curY % 2 === 0);
        return { label: SPECIES[c.species] || c.species, inSeason: onNow, runId: c.run || "" };
      });
      var spLines = cal.filter(function (c) { return c.note; }).map(function (c) {
        return { k: SPECIES[c.species] || c.species, v: c.note };
      });
      var rn = val(h, "rig_notes");
      if (rn && rn.text) spLines.push({ k: "Rigs", v: rn.text });
      fishSpec = { species: spPills, lines: spLines, rigs: rigs, foldLabel: "Species & rigs (" + (spLines.length + rigs.length) + ")" };
    }
    var reconFacts = [];
    var sum = h.summary || (h.__parent ? "" : p.summary);
    if (sum) reconFacts.push(sum);
    var fd = val(h, "fish_depth_note");
    if (fd) reconFacts.push(fd);
    var bot = val(h, "bottom_composition");
    if (bot) reconFacts.push({ k: "Bottom", v: bot });
    var plays = [
      ["flood_plan", "Flood (incoming)", "flood"],
      ["ebb_plan", "Ebb (outgoing)", "ebb"],
      ["slack_plan", "Slack & turn", "slack"]
    ].map(function (row) {
      var x = val(h, row[0]);
      if (!x || !x.text) return "";
      return "<div><b>" + row[1] + "</b>" + esc(x.text) + "</div>";
    }).filter(Boolean).join("");
    var subs = h.__parent ? [] : (p.sub_holes || []).map(function (x) { return { id: x.spot_id, name: x.name }; });
    var calHtml = speciesMonths(cal, false);
    var hz = (val(h, "hazards") || []).map(function (x) { return x.text; }).filter(Boolean);
    var vc = val(h, "vessel_class");
    var ah = areaHero(h);
    return {
      id: "hole:" + h.spot_id,
      kind: "hole",
      water_type: "marine",
      kindLabel: h.__parent ? "Sub-hole" : "Hole",
      name: h.name,
      lat: h.lat,
      lon: h.lon,
      marineArea: area,
      heroUrl: ah ? ah.url : heroURL(h.lat, h.lon),
      heroSvg: ah ? ah.svg : "",
      meta: meta,
      summary: sum,
      primeTidePhase: val(h, "prime_tide_phase") || "",
      depthBand: b,
      depthSource: val(h, "depth_source") || "",
      structureType: STRUCT[val(h, "structure_type")] || "",
      shoreAccess: val(h, "shore_access") || null,
      floodPlan: val(h, "flood_plan") || null,
      ebbPlan: val(h, "ebb_plan") || null,
      slackPlan: val(h, "slack_plan") || null,
      rigNotes: val(h, "rig_notes") || null,
      speciesCalendar: cal,
      verificationStatus: h.verification_status || "",
      verificationNotes: val(h, "verification_notes") || "",
      asOf: h.as_of || (p && p.as_of) || "",
      currentStation: stNear || null,
      fish: fishSpec,
      recon: {
        plate: b ? { mode: "band", band: b, structure: val(h, "structure_type"), label: struct || "Depth profile" } : null,
        facts: reconFacts.slice(0, 3),
        playbookHtml: plays ? '<div class="rb-play">' + plays + "</div>" : "",
        band: b,
        subHoles: subs
      },
      when: {
        passBadge: vc ? (VESSEL[vc] || vc) : "",
        banner: alert ? { title: "Area line", text: alert.text } : null,
        calendarHtml: calHtml,
        hazards: hz,
        links: val(h, "rules_links") || []
      },
      sources: (function () {
        var list = (p.sources || []).map(function (x) { return { title: x.title, url: x.url, kind: x.kind, as_of: x.as_of }; });
        if (stNear && stNear.id && !list.some(function (x) { return /tidesandcurrents\.noaa\.gov/i.test(x.url || ""); })) {
          var predCur = window.SalishPredictions && window.SalishPredictions.currents ? window.SalishPredictions.currents[stNear.id] : null;
          var noaaName = (predCur && (predCur.station_name || predCur.name)) || stNear.name || stNear.spot || stNear.id;
          var predUrl = predCur && /^https?:\/\//i.test(String(predCur.source_url || "")) ? String(predCur.source_url) : "";
          var noaaUrl = predUrl || ("https://tidesandcurrents.noaa.gov/noaacurrents/predictions.html?id=" + encodeURIComponent(stNear.id));
          list.push({
            title: "NOAA CO-OPS current predictions — " + noaaName + " (" + stNear.id + ")",
            url: noaaUrl
          });
        }
        return list;
      })()
    };
  }

  // Require an explicit, sourced species + run + marine area join. Do not
  // infer a local recommendation from a regional or freshwater run alone.
  function runTarget(h, run) {
    var D = window.SalishDepth;
    if (!h || !run || !D || !D.targetRangeFtMLLW || !Array.isArray(run.units) ||
        !run.id || !run.species || !h.spot_id || !h.name || !h.depth_source ||
        !Number.isFinite(h.lon) || !Number.isFinite(h.lat) ||
        Math.abs(h.lon) > 180 || Math.abs(h.lat) > 90) return null;
    var intent = window.SalishIntent, plan = intent && intent.read && intent.read().plan;
    if (plan && (/^(clam|crab|rivers)$/.test(plan.activity) ||
        (plan.activity === "shore" && h.vessel_class !== "shore"))) return null;
    var area = String(h.marine_area || "").replace(/^MA\s*/i, "");
    if (!/^(?:[1-7]|8-[12]|9|1[0-3])$/.test(area) || run.units.indexOf("ma:" + area) < 0 ||
        !Array.isArray(h.species_calendar) || !h.species_calendar.some(function (c) {
          return c && c.run === run.id && c.species === run.species;
        })) return null;
    var range = D.targetRangeFtMLLW(h.prime_depth_band_ft_mllw);
    return range && { id: h.spot_id, name: h.name, area: area, range: range };
  }
  function runTargets(run) {
    return (data && data.spots || []).map(function (h) { return runTarget(h, run); }).filter(Boolean);
  }
  var selectionGeneration = 0, fitOnResize = false, openId = null;
  function cancelPendingHole() { ++selectionGeneration; }
  ["salish:card", "salish:card-close", "pagehide", "popstate", "pointerdown"].forEach(function (type) {
    window.addEventListener(type, function () {
      cancelPendingHole();
      if (type === "salish:card-close" && openId) { openId = null; select(null); }
    }, true);
  });
  window.addEventListener("salish:activity", function (e) {
    if (!(e && e.detail && e.detail.place)) cancelPendingHole();
  }, true);
  window.addEventListener("keydown", function (e) {
    if (!e) return;
    if (e.key === "Escape") { cancelPendingHole(); return; }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight" ||
         e.key === "+" || e.key === "=" || e.key === "-") &&
        e.target && typeof e.target.closest === "function" && e.target.closest("#map")) {
      cancelPendingHole();
    }
  }, true);
  window.addEventListener("wheel", function (e) {
    if (e && e.target && typeof e.target.closest === "function" && e.target.closest("#map")) {
      cancelPendingHole();
    }
  }, true);
  function open(id, wanted, run, fromMapTap) {
    var generation = ++selectionGeneration;
    return load().then(function () {
      if (generation !== selectionGeneration) return false;
      var h = Object.prototype.hasOwnProperty.call(byId, id) && byId[id];
      if (!h || !window.SalishOpenCard || (wanted && !wanted())) return;
      if (run) {
        var target = runTarget(h, run);
        if (!target || !map || !window.SalishDepth.showTargetFtMLLW ||
            !window.SalishDepth.showTargetFtMLLW(target.range)) return false;
      }
      var p = h.__parent || h, vc = h.vessel_class || p.vessel_class, sa = h.shore_access || p.shore_access;
      var access = (vc === "shore" || sa) ? ["boat", "shore"] : vc ? ["boat"] : null;
      fitOnResize = !wanted && !fromMapTap && !run;
      var cameraMap = (typeof map !== "undefined" && map) ? map : null;
      var callerOwnsCamera = !!(cameraMap && ((fitOnResize && typeof cameraMap.fitBounds === "function") || (!wanted && !fromMapTap && run && typeof cameraMap.easeTo === "function")));
      var opts = {
        ref: { kind: "hole", id: h.spot_id },
        placeCtx: { kind: "hole", id: h.spot_id, water: "salt", access: access },
        preserveCamera: !!wanted,
        fromMapTap: !!fromMapTap,
        deferCameraToCaller: callerOwnsCamera,
        immediateDesktopReveal: !wanted
      };
      if (window.SalishRecon) {
        window.SalishRecon.open(reconSpec(h), [h.lon, h.lat], opts);
      } else {
        window.SalishOpenCard(card(h), [h.lon, h.lat], opts);
        var el = document.getElementById("card");
        if (el) wire(el, h);
      }
      openId = id;
      var postOpenGen = selectionGeneration;
      var postOpenSeq = window.SalishCardLifecycle && typeof window.SalishCardLifecycle.openSeq === "function" ? window.SalishCardLifecycle.openSeq() : null;
      var cardStillActive = function () {
        var curCard = typeof document !== "undefined" && typeof document.getElementById === "function" ? document.getElementById("card") : null;
        var curSeq = window.SalishCardLifecycle && typeof window.SalishCardLifecycle.openSeq === "function" ? window.SalishCardLifecycle.openSeq() : null;
        return !(openId !== id || (wanted && !wanted()) || (curCard && curCard.hidden) || (postOpenSeq !== null && curSeq !== postOpenSeq));
      };
      var runCamera = function () {
        // Current-card selection tracks supersession/close/wanted, not pointerdown on the open card.
        if (!cardStillActive()) return;
        select(h);
        // Camera movement yields to any user pointerdown, Escape, navigation, or activity change since open.
        if (postOpenGen !== selectionGeneration) return;
        if (run) {
          // Minor lines are visible at z11+. Stop the preceding camera animation.
          if (map && map.stop) map.stop();
          if (map && map.easeTo) map.easeTo({ center: [h.lon, h.lat], zoom: 12, duration: 0 });
        } else if (fitOnResize) {
          var reducedM = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
          var isDesk = !(window.matchMedia && window.matchMedia("(max-width:899px)").matches);
          if (isDesk && !reducedM && typeof setTimeout === "function") {
            // Avoid WebGL fitBounds redraw competing with the 140ms normal-motion desktop card slide.
            setTimeout(function () {
              if (!cardStillActive() || postOpenGen !== selectionGeneration) return;
              fit(h);
            }, 145);
          } else {
            fit(h);
          }
        }
      };
      if (typeof requestAnimationFrame === "function" && typeof setTimeout === "function") {
        requestAnimationFrame(function () { setTimeout(runCamera, 0); });
      } else if (typeof setTimeout === "function") {
        setTimeout(runCamera, 0);
      } else {
        runCamera();
      }
      return true;
    }).catch(function () {});
  }

  // ---------- map ----------
  function circle(lon, lat, rnm, n) {
    var out = [], k = Math.cos(lat * Math.PI / 180);
    for (var i = 0; i <= n; i++) {
      var a = i / n * 2 * Math.PI;
      out.push([lon + Math.sin(a) * rnm / 60 / k, lat + Math.cos(a) * rnm / 60]);
    }
    return out;
  }
  // Bounds of a hole's area: the footprint, else its approximate ring, else the pin.
  function holeBox(x) {
    if (x.bbox && x.bbox.length === 4) return x.bbox;
    var r = x.approx_radius_nm || 0.3, k = Math.cos(x.lat * Math.PI / 180);
    return [x.lon - r / 60 / k, x.lat - r / 60, x.lon + r / 60 / k, x.lat + r / 60];
  }
  // Fly to the whole area, clear of the side panel and the card (respects resizable width & phone snaps).
  function fit(h) {
    var m = map;
    if (!m || !m.fitBounds) return;
    var b = holeBox(h);
    if (!h.__parent && !h.bbox) (h.sub_holes || []).forEach(function (x) { var c = holeBox(x); b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])]; });
    var pad;
    if (window.SalishCardPadding) {
      pad = window.SalishCardPadding();
    } else {
      var W = window.innerWidth, H = window.innerHeight, cardEl = document.getElementById("card"), sh = document.getElementById("sheet") || document.querySelector(".sheet");
      pad = { top: 108, bottom: 48, left: 40, right: 40 };
      if (phone()) {
        var topY = cardEl && !cardEl.hidden ? cardEl.offsetTop : H * 0.5;
        pad.bottom = Math.max(40, Math.min(H - topY + 16, H - pad.top - 140));
      } else {
        if (cardEl && !cardEl.hidden && cardEl.offsetWidth) pad.right = Math.max(40, W - cardEl.offsetLeft + 24);
        if (sh && sh.offsetWidth && sh.offsetLeft < W / 2) pad.left = Math.max(40, sh.offsetLeft + sh.offsetWidth + 24);
        if (W - pad.left - pad.right < 200) { pad.left = 40; pad.right = Math.max(40, W - 240 - 40); }
      }
    }
    try { m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, maxZoom: 14, duration: 700 }); } catch (e) { /* bad bounds */ }
  }
  function fpKind(x) { return x.footprint_method === "approximate" ? "afp" : "fp"; }
  // Stable geometry is assembled once. Selection changes only the previous
  // and next IDs and, for a complex, one aggregate outline of its members.
  var selectedKeys = [];
  function selectionFC() {
    var features = [];
    (data.spots || []).forEach(function (parent) {
      var polygons = [];
      [parent].concat(parent.sub_holes || []).forEach(function (h) {
        var geom = h.footprint, kind = fpKind(h);
        if (geom && geom.coordinates) {
          if (parent.sub_holes && parent.sub_holes.length) {
            polygons = polygons.concat(geom.type === "MultiPolygon" ? geom.coordinates : [geom.coordinates]);
          }
        } else if (h.approx_radius_nm) {
          kind = "approx";
          geom = { type: "LineString", coordinates: circle(h.lon, h.lat, h.approx_radius_nm, 48) };
        } else return;
        features.push({ type: "Feature", properties: { spot_id: h.spot_id, kind: kind }, geometry: geom });
      });
      if (polygons.length) features.push({ type: "Feature", properties: { spot_id: "group:" + parent.spot_id, kind: "fp" },
        geometry: { type: "MultiPolygon", coordinates: polygons } });
    });
    return { type: "FeatureCollection", features: features };
  }
  function select(h) {
    var m = map;
    if (!m || !m.setFeatureState || !data) return;
    ensureSel(m);
    var next = h ? [h.spot_id] : [];
    if (h && top(h).sub_holes && top(h).sub_holes.length) next.push("group:" + top(h).spot_id);
    selectedKeys.forEach(function (id) {
      if (next.indexOf(id) < 0) m.setFeatureState({ source: SEL, id: id }, { emphasis: 0 });
    });
    next.forEach(function (id, i) {
      if (selectedKeys.indexOf(id) < 0) m.setFeatureState({ source: SEL, id: id }, { emphasis: i ? 1 : 2 });
    });
    selectedKeys = next;
  }
  function isLight() { return document.documentElement.dataset.theme === "light"; }
  function applyTheme() {
    if (!map) return;
    var light = isLight(), brass = light ? "#8A6A12" : "#D9B44A", brassFill = light ? "#C9A441" : "#D9B44A";
    var line = light ? "#1F7F78" : "#6CC9BD";
    if (map.getLayer("hs-area")) {
      map.setPaintProperty("hs-area", "line-color", line);
      map.setPaintProperty("hs-area", "line-opacity", ["interpolate", ["linear"], ["zoom"], 11, light ? 0.34 : 0.18, 13, light ? 0.52 : 0.3]);
    }
    ["hs-sel-line", "hs-sel-afp", "hs-sel-approx"].forEach(function (id) {
      if (map.getLayer(id)) map.setPaintProperty(id, "line-color", brass);
    });
    if (map.getLayer("hs-sel-fill")) map.setPaintProperty("hs-sel-fill", "fill-color", brassFill);
    if (map.getLayer("hs-pt")) {
      map.setPaintProperty("hs-pt", "circle-stroke-color", brassFill);
      map.setPaintProperty("hs-pt", "circle-color", light ? "rgba(248,243,230,.9)" : "rgba(10,26,23,.88)");
    }
    if (map.getLayer("hs-dot")) map.setPaintProperty("hs-dot", "circle-color", brassFill);
  }
  function ensureSel(m) {
    if (m.getSource(SEL)) return;
    var light = isLight(), line = light ? "#8A6A12" : "#D9B44A";
    selectedKeys = [];
    m.addSource(SEL, { type: "geojson", promoteId: "spot_id", data: selectionFC() });
    var emphasis = ["coalesce", ["feature-state", "emphasis"], 0];
    function selected(on, context) { return ["match", emphasis, 2, on, 1, context, 0]; }
    // Brass target accent on both Paper and Cover themes; the selected area is stronger, the other parts of the complex stay faint.
    m.addLayer({ id: "hs-sel-fill", type: "fill", source: SEL, filter: ["in", ["get", "kind"], ["literal", ["fp", "afp"]]],
      paint: { "fill-color": light ? "#C9A441" : "#D9B44A", "fill-opacity": selected(0.18, 0) } });
    m.addLayer({ id: "hs-sel-line", type: "line", source: SEL, filter: ["==", ["get", "kind"], "fp"],
      paint: { "line-color": line, "line-width": selected(2.0, 1), "line-opacity": selected(0.95, 0.5) } });
    m.addLayer({ id: "hs-sel-afp", type: "line", source: SEL, filter: ["==", ["get", "kind"], "afp"],
      paint: { "line-color": line, "line-width": selected(2.0, 1), "line-opacity": selected(0.95, 0.5), "line-dasharray": [2, 2] } });
    m.addLayer({ id: "hs-sel-approx", type: "line", source: SEL, filter: ["==", ["get", "kind"], "approx"],
      paint: { "line-color": line, "line-width": selected(2.0, 1.1), "line-opacity": selected(0.95, 0.45), "line-dasharray": [2, 2] } });
  }
  // Every hole's area, for the faint outline layer (Hotspots on, zoom >= 11).
  function areasFC() {
    var out = [];
    (data.spots || []).forEach(function (s) {
      [s].concat(s.sub_holes || []).forEach(function (x) {
        if (x.footprint && x.footprint.coordinates) out.push({ type: "Feature", properties: { id: x.spot_id, sub: x.__parent ? 1 : 0 }, geometry: x.footprint });
      });
    });
    return { type: "FeatureCollection", features: out };
  }
  function pointsFC() {
    var a = [], b = [];
    (data.spots || []).forEach(function (s) {
      a.push({ type: "Feature", properties: { id: s.spot_id }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } });
      (s.sub_holes || []).forEach(function (h) { b.push({ type: "Feature", properties: { id: h.spot_id }, geometry: { type: "Point", coordinates: [h.lon, h.lat] } }); });
    });
    return [{ type: "FeatureCollection", features: a }, { type: "FeatureCollection", features: b }];
  }
  function addLayers(m) {
    if (layersAdded || !data) return;
    layersAdded = true;
    var fc = pointsFC();
    if (m.setFeatureState) ensureSel(m);
    m.addSource(SRC, { type: "geojson", data: fc[0], cluster: true, clusterRadius: 36, clusterMaxZoom: 8, attribution: "Holes: NOAA ENC, NOAA OCS BlueTopo, WDFW; tactics cited in each card" });
    m.addSource(SUB, { type: "geojson", data: fc[1] });
    m.addSource(AREA, { type: "geojson", data: areasFC() });
    var vis = wanted() ? "visible" : "none";
    var light = isLight();
    // Faint area outlines only: no fill, no labels on the water (DESIGN.md).
    var brassFill = light ? "#C9A441" : "#D9B44A";
    var tideLine = light ? "#1F7F78" : "#6CC9BD";
    m.addLayer({ id: "hs-area", type: "line", source: AREA, minzoom: 11, filter: ["==", ["get", "sub"], 0], layout: { visibility: vis },
      paint: { "line-color": tideLine, "line-width": 1, "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, light ? 0.34 : 0.18, 13, light ? 0.52 : 0.3] } });
    m.addLayer({ id: "hs-cl", type: "circle", source: SRC, filter: ["has", "point_count"], layout: { visibility: vis },
      paint: { "circle-color": light ? "rgba(18,54,47,.92)" : "rgba(10,26,23,.9)", "circle-stroke-color": brassFill, "circle-stroke-width": 1.8, "circle-radius": 12 } });
    m.addLayer({ id: "hs-cn", type: "symbol", source: SRC, filter: ["has", "point_count"],
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": light ? "#F8F3E6" : "#EFE7D3" } });
    m.addLayer({ id: "hs-sub-pt", type: "circle", source: SUB, minzoom: 11.5, layout: { visibility: vis },
      paint: { "circle-color": light ? "rgba(248,243,230,.85)" : "rgba(10,26,23,.8)", "circle-stroke-color": brassFill, "circle-stroke-width": 1.6, "circle-radius": 4 } });
    m.addLayer({ id: "hs-pt", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis },
      paint: { "circle-color": light ? "rgba(248,243,230,.9)" : "rgba(10,26,23,.88)", "circle-stroke-color": brassFill, "circle-stroke-width": 2.2, "circle-radius": 6 } });
    m.addLayer({ id: "hs-dot", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis },
      paint: { "circle-color": brassFill, "circle-radius": 1.6 } });
    // Invisible touch targets (about 40 px).
    m.addLayer({ id: "hs-hit", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis }, paint: { "circle-radius": 20, "circle-color": "#000", "circle-opacity": 0.01 } });
    m.addLayer({ id: "hs-sub-hit", type: "circle", source: SUB, minzoom: 11.5, layout: { visibility: vis }, paint: { "circle-radius": 16, "circle-color": "#000", "circle-opacity": 0.01 } });
    var tl = window.SalishTapLayers = window.SalishTapLayers || [];
    HIT.forEach(function (l) { if (tl.indexOf(l) < 0) tl.push(l); });
    ["hs-hit", "hs-sub-hit"].forEach(function (l) {
      m.on("click", l, function (e) {
        // A sub-hole ring wins over its complex pin when both are under the finger.
        var f = m.queryRenderedFeatures(e.point, { layers: ["hs-sub-hit"].filter(function (x) { return m.getLayer(x); }) })[0] || (e.features && e.features[0]);
        if (f && f.properties && f.properties.id) open(f.properties.id, null, null, true);
      });
    });
    m.on("click", "hs-cl", function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      var gen = ++selectionGeneration;
      Promise.resolve(m.getSource(SRC).getClusterExpansionZoom(f.properties.cluster_id)).then(function (z) {
        if (gen !== selectionGeneration || !m.getLayer("hs-cl") || m.getLayoutProperty("hs-cl", "visibility") === "none") return;
        m.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.5, 14), duration: 600 });
      }).catch(function () {});
    });
    HIT.forEach(function (l) {
      m.on("mouseenter", l, function () { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", l, function () { m.getCanvas().style.cursor = ""; });
    });
  }
  function wanted() {
    var b = document.getElementById("hsLayer");
    if (b) return b.checked;
    var s = lsGet(KEY);
    return s === null ? true : s === "1";
  }
  function setVisible(on) {
    var b = document.getElementById("hsLayer");
    if (b) b.checked = !!on;
    lsSet(KEY, on ? "1" : "0");
    if (!on) { apply(); return; }
    load().then(function () { if (map) { addLayers(map); apply(); } }).catch(function () {});
  }
  function apply() {
    if (!map || !layersAdded) return;
    var v = wanted() ? "visible" : "none";
    ["hs-area", "hs-cl", "hs-cn", "hs-sub-pt", "hs-pt", "hs-dot", "hs-hit", "hs-sub-hit"].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", v); });
  }

  // ---------- Layers panel ----------
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("hsLayer")) return;
    var lab = document.createElement("label");
    lab.className = "ly-row";
    lab.innerHTML = '<i class="ly-key ly-hole" aria-hidden="true"></i><span class="ly-tx"><b>Named holes</b><small>Local playbooks</small></span><input type="checkbox" id="hsLayer" class="ly-sw">';
    var placesList = panel.querySelector('[data-group="access"] .ly-list') || panel.querySelector('[data-group="places"] .ly-list') || panel.querySelector('[data-group="fish"] .ly-list');
    if (placesList) placesList.insertBefore(lab, placesList.firstChild);
    else panel.appendChild(lab);
    var box = lab.querySelector("input");
    var saved = lsGet(KEY);
    box.checked = saved === null ? true : saved === "1";
    box.addEventListener("change", function () { setVisible(box.checked); });
  }

  // ---------- search (discover.js) ----------
  var ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2" fill="#fff"/><path d="M3 20c3-2 6 2 9 0s6 2 9 0" fill="none" stroke="#5FB3A3" stroke-width="1.6" stroke-linecap="round"/></svg>';
  function score(h, q) {
    var aliases = (h.local_aliases || []).slice();
    var more = [(h.__parent ? h.__parent.name : ""), h.marine_area ? "marine area " + h.marine_area : "", h.kind || ""].join(" ");
    if (window.SalishSearchMatch && window.SalishSearchMatch.score) {
      var best = 0;
      [h.name].concat(aliases).forEach(function (n) {
        best = Math.max(best, window.SalishSearchMatch.score(q, n, more, aliases));
      });
      return best;
    }
    var best = 0;
    [h.name].concat(aliases).forEach(function (n) {
      var t = norm(n);
      if (!t) return;
      if (t === q) best = Math.max(best, 100);
      else if (t.indexOf(q) === 0) best = Math.max(best, 80);
      else if ((" " + t).indexOf(" " + q) >= 0) best = Math.max(best, 60);
      else if (t.indexOf(q) >= 0) best = Math.max(best, 40);
    });
    if (!best) {
      var words = q.split(" "), hay = norm([h.name].concat(aliases).join(" ") + " " + more);
      if (words.length > 1 && words.every(function (w) { return hay.indexOf(w) >= 0; })) best = 50;
    }
    return best;
  }
  var refreshQ = null;
  var provider = {
    name: "Hotspots & named holes", rank: 12,
    examples: ["Shipwreck", "Possession East Bar", "Tin Shed", "Racetrack", "Jeff Head"],
    search: function (q) {
      var nq = norm(q);
      if (!nq) return [];
      if (!data) {
        // First search: load the list, then re-run the same query once it arrives.
        refreshQ = q;
        load().then(function () {
          var ds = document.querySelector(".ds");
          var inp = ds && ds.querySelector("input");
          var dsOpen = !!(ds && ds.classList.contains("show") && !ds.inert && !ds.hasAttribute("inert") && !ds.hidden);
          if (dsOpen && inp && window.SalishSearch && refreshQ != null && inp.value === refreshQ) window.SalishSearch.open(inp.value);
          refreshQ = null;
        }).catch(function () {});
        return [];
      }
      var all = [];
      Object.keys(byId).forEach(function (id) { var h = byId[id], s = score(h, nq); if (s) all.push([s, h]); });
      all.sort(function (a, b) { return b[0] - a[0] || a[1].name.localeCompare(b[1].name); });
      return all.slice(0, 8).map(function (x) {
        var h = x[1], b = band(h);
        return { title: h.name, sub: "Named hole" + (h.__parent ? " in " + h.__parent.name : "") + (val(h, "marine_area") ? " · Area " + val(h, "marine_area") : "") + (b ? " · " + bandText(b) : ""),
          icon: ICON_SVG, action: function () { open(h.spot_id); } };
      });
    }
  };
  if (window.SalishSearch && window.SalishSearch.register) window.SalishSearch.register(provider);
  else (window.SalishSearchPending = window.SalishSearchPending || []).push(provider);

  // ---------- start ----------
  function start() {
    map = window.SalishMap;
    if (!map) return;
    addPanel();
    // Warm hotspots.json JSON fetch once map is ready without blocking first paint; layer mounting still waits for afterFirstPaint.
    if (wanted()) load().catch(function () {});
    var bootHoles = function () { if (wanted()) setVisible(true); };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(bootHoles);
    else if (window.requestIdleCallback) window.requestIdleCallback(bootHoles, { timeout: 900 });
    else setTimeout(bootHoles, 200);
    var cardEl = document.getElementById("card");
    // Clear the outline when the card closes or shows something else.
    if (cardEl && window.MutationObserver) new MutationObserver(function () {
      if (openId && (cardEl.hidden || (!cardEl.querySelector(".hs-live") && !cardEl.querySelector('[data-recon-brief="hole"]')))) { openId = null; select(null); }
    }).observe(cardEl, { attributes: true, attributeFilter: ["hidden"], childList: true });
    // Keep the status line true to the viewed time.
    var refresh = function () {
      if (!openId || !cardEl || cardEl.hidden) return;
      var h = byId[openId];
      if (!h) return;
      var live = cardEl.querySelector(".hs-live");
      if (live) { live.innerHTML = statusHTML(h); return; }
      // The open card tracks the selected map time, including late predictions.
      // Never overwrite a different place or replace the answer with a tide heuristic.
      if (window.SalishRecon && window.SalishRecon.refreshCurrent) window.SalishRecon.refreshCurrent(cardEl);
    };
    if (window.SalishTime) window.SalishTime.onChange(refresh);
    window.addEventListener("salish:predictions", refresh);
    window.addEventListener("salish:card-resize", function () {
      if (fitOnResize && openId && byId[openId] && cardEl && !cardEl.hidden) fit(byId[openId]);
    });
    window.addEventListener("salish:theme", applyTheme);
    setInterval(refresh, 60000);
  }
  if (window.SalishReady) start();
  else window.addEventListener("salish:ready", start);

  window.SalishHotspots = { runTargets: runTargets, open: open, list: function () { return data ? data.spots : []; }, setVisible: setVisible, load: load };
  window.dispatchEvent(new Event("salish:hotspots-ready"));
  if (window.SalishCardState) window.SalishCardState.restore("hole", open);
})();
