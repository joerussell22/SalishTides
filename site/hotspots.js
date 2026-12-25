// SalishTides hotspots & named holes (data/hotspots/*.json -> ./data/hotspots.json,
// built by scripts/build_hotspots.py; schema in data/hotspots/SCHEMA.md).
//
// Map surface (DESIGN.md "Map surface rules"): one Layers toggle under Places,
// OFF by default and remembered on this device. When on: small monochrome pins,
// clustered when zoomed out, no labels or badges on the water. Sub-holes show as
// small rings only from zoom 11.5, and every complex's outline as a faint line from
// zoom 11 (no fill, no labels). A hole is an AREA, not a dot, and its outline is
// the named feature only (the chart's sea-area polygon, or one connected piece of
// BlueTopo ground; else a dashed "approximate area" ring): drawn once when its
// card opens, the map fits to it, and it goes away with the card. A sub-hole's
// card shows that sub-hole's own outline, never a patch of its complex's.
//
// Fish water (issue #79, Round 3 rule 2): the water near a hole that fits its
// fishing profile (its published depth band; flat bottom on a bank or a shelf),
// a layer of its own and never part of the outline. Hatched, within about 2 nm,
// on only from the card's button, labelled "Fits the profile: ...", off with
// the card. Its outlines sit in ./data/fish_water.json and are fetched the first
// time a card asks (scripts/build_fish_water.py derives them).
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
// API: window.SalishHotspots.open(spotId) · .list() · .setVisible(on) · .toggleFishWater(spotId, button)
(function () {
  "use strict";
  var URL_DATA = "./data/hotspots.json", KEY = "st-hotspots";
  var SRC = "hs-pts", SUB = "hs-sub", SEL = "hs-sel", AREA = "hs-areas";
  var FISH = "hs-fw", HATCH = "hs-hatch";  // fish water: a source of its own; the hatch is drawn in code, not an art file
  var HIT = ["hs-cl", "hs-hit", "hs-sub-hit"];
  var NM = 1852, HOUR = 3600000, SLACK_SOON = 45 * 60000;
  var data = null, loading = null, byId = {}, openId = null, map = null, layersAdded = false;
  var fish = { on: null, button: null, data: null, loading: null };
  var MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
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
    ".chip.hs{background:#E8EDF2}",
    ".hs-status{display:flex;align-items:center;gap:8px;margin:10px 0 4px;font-size:14px;font-weight:600}",
    ".hs-dot{flex:none;width:10px;height:10px;border-radius:50%;background:var(--muted)}",
    ".hs-status.in .hs-dot{background:var(--teal);box-shadow:0 0 0 4px rgba(95,179,163,.25)}",
    ".hs-status.soon .hs-dot{background:#F2B35B;box-shadow:0 0 0 4px rgba(242,179,91,.22)}",
    ".hs-status.off{color:var(--muted)}",
    ".hs-why{font-size:14px;color:var(--muted);margin:0 0 8px}",
    ".hs-sum{margin:8px 0 10px;line-height:1.45}",
    ".hs-alert{margin:8px 0;padding:10px 12px;border-radius:12px;border:1px solid rgba(242,179,91,.35);background:rgba(242,179,91,.08);font-size:14px;line-height:1.4}",
    ".hs-alert b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#F2B35B;margin-bottom:2px}",
    ".hs-btns{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}",
    ".hs-btns button{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:var(--text);font:600 14px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".hs-btns button.go{background:var(--teal);border-color:var(--teal);color:#0F141A}",
    ".hs-ok{font-size:14px;color:var(--teal);transition:opacity .4s}.hs-ok.gone{opacity:0}",
    ".hs-dos h4{margin:18px 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".hs-dos p,.hs-dos li{font-size:14px;line-height:1.45;margin:4px 0}",
    ".hs-dos ul{margin:0;padding-left:18px}",
    ".hs-play{display:grid;gap:8px}",
    ".hs-play div{padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08)}",
    ".hs-play div.now{border-color:var(--teal);background:rgba(95,179,163,.10)}",
    ".hs-play b{display:block;font-size:14px;margin-bottom:2px}",
    ".hs-play .f b{color:var(--flood)}.hs-play .e b{color:var(--ebb)}.hs-play .s b{color:var(--text)}",
    ".hs-cal{width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed}",
    ".hs-cal th{font-weight:600;color:var(--muted);padding:2px 0;text-align:center}",
    ".hs-cal th.hs-spn{text-align:left;width:74px;color:var(--text)}",
    ".hs-cal td{height:16px;padding:1px}.hs-cal td i{display:block;height:12px;border-radius:3px;background:rgba(255,255,255,.06)}",
    ".hs-cal td.on i{background:var(--teal)}.hs-cal td.now i{outline:1px solid var(--text)}",
    ".hs-chips{display:flex;flex-wrap:wrap;gap:6px}",
    ".hs-chips button{min-height:40px;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:transparent;color:var(--text);font:500 14px/1 inherit;cursor:pointer}",
    ".hs-src{font-size:12px;color:var(--muted)}.hs-src a{color:var(--muted)}",
    ".hs-n{font-size:12px;color:var(--muted);vertical-align:super;margin-left:2px}",
    ".hs-tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.16);color:var(--muted);margin-left:6px;vertical-align:1px}",
    ".hs-fine{font-size:12px;color:var(--muted);margin-top:14px}",
    ".hero .pin.hs-pin{background:#E8EDF2;box-shadow:0 0 0 6px rgba(232,237,242,.35),0 0 0 14px rgba(232,237,242,.12)}"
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
    var slackIn = s.nextSlack ? Date.parse(s.nextSlack.time_utc) - now : null;
    var running = s.phase === "flood" ? "flooding" : s.phase === "ebb" ? "ebbing" : "at slack";
    out.why = "Now " + running + " at " + where + (st.distance_nm > 5 ? ". Far from the hole: treat times as a rough guide" : "") + ".";
    if (prime === "slack") {
      var last = null, ev = stationEvents(st.id) || [];
      ev.forEach(function (e) { var t = Date.parse(e.time_utc); if (e.type === "slack" && t <= now) last = t; });
      if ((last && now - last <= HOUR) || (slackIn != null && slackIn <= HOUR)) { out.cls = "in"; out.text = "In phase now · slack window"; }
      else if (slackIn != null) { out.cls = slackIn <= 2 * HOUR ? "soon" : "off"; out.text = "Off-tide · slack in " + inWords(slackIn) + " (" + pt(Date.parse(s.nextSlack.time_utc)) + ")"; }
      return out;
    }
    if (slackIn != null && slackIn <= SLACK_SOON) {
      out.cls = "soon"; out.text = "Slack in " + inWords(slackIn) + " · " + pt(Date.parse(s.nextSlack.time_utc)) + ", " + s.nextSlack.label;
      return out;
    }
    if (!prime) { out.text = "No tide side given for this hole"; return out; }
    if (prime === "either") {
      if (s.phase === "flood" || s.phase === "ebb") { out.cls = "in"; out.text = "In phase now · fishes on both tides"; }
      else out.text = "Slack now · the tide is turning";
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
  // Hero for a hole with an outline: USGS imagery framed on it, with the outline drawn in an SVG
  // inside the (animated) image layer so they move together. A sub-hole's hero adds its complex's
  // outline faintly, to show where in the complex it lies.
  function merc(lon, lat) { return [lon * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137]; }
  function areaHero(h) {
    var p = top(h);
    if (!h.footprint || !h.footprint.coordinates) return null;
    var list = h.__parent && p.footprint && p.footprint.coordinates ? [p, h] : [h];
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
      '<div class="hs-btns"><button type="button" class="hs-more" aria-expanded="false">Hole details ▾</button><button type="button" class="hs-gpx">Send to my boat</button>' +
      (hasFish(h) ? '<button type="button" class="hs-fw" aria-pressed="false">Show fish water</button>' : "") + '<span class="hs-ok" hidden></span></div>' +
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
  function calendar(list) {
    if (!list || !list.length) return "";
    var m = window.SalishTime ? window.SalishTime.pt(NOW()).m : new Date().getMonth() + 1;
    var head = '<tr><th class="hs-spn"></th>' + MONTHS.map(function (x, i) { return '<th title="' + MONTH_NAMES[i] + '">' + x + "</th>"; }).join("") + "</tr>";
    var rows = list.map(function (c) {
      var spLabel = SPECIES[c.species] || c.species;
      return '<tr><th class="hs-spn"><button type="button" class="tap-link" data-tap-species="' + esc(c.species) + '" aria-label="Open ' + esc(spLabel) + ' Fish guide">' + esc(spLabel) + "</button></th>" + MONTHS.map(function (x, i) {
        var on = c.months.indexOf(i + 1) >= 0;
        return '<td class="' + (on ? "on" : "") + (i + 1 === m ? " now" : "") + '"><i title="' + MONTH_NAMES[i] + (on ? ": yes" : "") + '"></i></td>';
      }).join("") + "</tr>";
    }).join("");
    var notes = list.map(function (c) {
      var spLabel = SPECIES[c.species] || c.species;
      return '<li><button type="button" class="tap-link" data-tap-species="' + esc(c.species) + '" aria-label="Open ' + esc(spLabel) + ' Fish guide">' + esc(spLabel) + ":</button> " + esc(c.note || "") + refs(c.src) +
        (c.run && window.SalishRuns ? ' <button type="button" class="hs-run" data-run="' + esc(c.run) + '" style="background:none;border:0;color:var(--teal);font:inherit;cursor:pointer;padding:0">Run calendar</button>' : "") + "</li>";
    }).join("");
    return '<table class="hs-cal" aria-label="Months by species">' + head + rows + "</table><ul>" + notes + "</ul>";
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
      return '<a class="tap-dir" href="' + esc(u) + '" target="_blank" rel="noopener" aria-label="Directions to ' + esc(l.name) + '">Directions ↗</a>';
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
    if (fs) out += "<p>Outline" + (h.footprint_area_km2 ? " (" + esc(h.footprint_area_km2) + " km²)" : "") + ": " + esc(outlineMethod(h)) + ". " + esc(fs) + "</p>";
    else if (h.approx_radius_nm) out += "<p>The dashed ring on the map marks an approximate area; there is no surveyed outline.</p>";
    if (h.fish_water && h.fish_water_source) out += "<p>Fish water" + (h.fish_water.km2 ? " (" + esc(h.fish_water.km2) + " km², hatched, a layer of its own)" : "") + ": " + esc(h.fish_water_source) + "</p>";
    var corr = h.__parent ? null : p.corrections;
    if (corr && corr.length) out += "<h4>What we corrected</h4><ul>" + corr.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul>";
    out += "<h4>Sources (" + srcs.length + ")</h4><ol class=\"hs-src\" style=\"padding-left:18px\">" + srcs.map(function (x) {
      var u = safeURL(x.url);
      var tag = window.SalishRecon && window.SalishRecon.sourceTag ? window.SalishRecon.sourceTag(x) : (x.kind === "forum" ? "Forum" : x.kind);
      return '<li value="' + esc(x.n) + '">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.title) + " ↗</a>" : esc(x.title)) + " · " + esc(tag) + (x.as_of ? ", read " + esc(x.as_of) : "") + "</li>";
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
    var fw = el.querySelector(".hs-fw");
    if (fw) fw.addEventListener("click", function () { fishToggle(h, fw); });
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
    var st = status(h), season = inSeason(h);
    var shortAns = (st.text || "")
      .replace(/ · best on the (flood|ebb), which starts in ([^(]+)\(([^)]+)\)/i, " · $1 $3 ($2)")
      .replace(/ · (flood|ebb) is this hole's tide/i, " · $1 tide")
      .replace(/ · the tide is turning/i, "")
      .replace(/\s+\)/g, ")")
      .trim();
    var ans = shortAns || (b ? bandText(b) + " · " + (area ? "MA " + area : "Puget Sound") : h.name);
    var tone = st.cls === "in" ? "active" : st.cls === "soon" ? "warn" : "";
    if (season === false) {
      ans = ans.replace("In phase now", "Tide fits");
      tone = "";
    }
    var nowLines = [];
    var stNear = val(h, "nearest_current_station");
    var sNow = stNear && window.SalishCurrentState ? window.SalishCurrentState(stNear.id, NOW()) : null;
    if (stNear && sNow && sNow.phase && sNow.phase !== "none") {
      var phWord = sNow.phase === "flood" ? "Flooding" : sNow.phase === "ebb" ? "Ebbing" : "Slack";
      var stLabel = stNear.spot || stNear.name;
      var distTxt = stNear.distance_nm >= 0.05 ? " (" + stNear.distance_nm.toFixed(1) + " nm)" : "";
      nowLines.push({
        text: phWord + " · " + stLabel + distTxt,
        tone: tone,
        stationId: stNear.id || "",
        stationName: stLabel || ""
      });
    } else if (st.why) {
      nowLines.push({
        text: st.why.replace(/\.$/, ""),
        tone: tone,
        stationId: stNear && stNear.id ? stNear.id : "",
        stationName: stNear ? (stNear.spot || stNear.name || "") : ""
      });
    }
    var cal = h.species_calendar && h.species_calendar.length ? h.species_calendar : h.__parent ? [] : (p.species_calendar || []);
    var curM = window.SalishTime ? window.SalishTime.pt(NOW()).m : new Date().getMonth() + 1;
    var curY = window.SalishTime ? window.SalishTime.pt(NOW()).y : new Date().getFullYear();
    var fishSpec = null;
    var rigs = val(h, "rigs") || [];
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
    var sCur = window.SalishCurrentState && val(h, "nearest_current_station") ? window.SalishCurrentState(val(h, "nearest_current_station").id, NOW()) : null;
    var nowPhase = sCur ? sCur.phase : null;
    var plays = [
      ["flood_plan", "Flood (incoming)", "flood"],
      ["ebb_plan", "Ebb (outgoing)", "ebb"],
      ["slack_plan", "Slack & turn", "slack"]
    ].map(function (row) {
      var x = val(h, row[0]);
      if (!x || !x.text) return "";
      var isNow = nowPhase === row[2];
      return '<div class="' + (isNow ? "now" : "") + '"><b>' + row[1] + (isNow ? " · now" : "") + "</b>" + esc(x.text) + "</div>";
    }).filter(Boolean).join("");
    var subs = h.__parent ? [] : (p.sub_holes || []).map(function (x) { return { id: x.spot_id, name: x.name }; });
    var calHtml = cal.length ? '<table class="rb-cal" aria-label="Months by species"><tr><th class="spn"></th>' +
      MONTHS.map(function (x, i) { return '<th title="' + MONTH_NAMES[i] + '">' + x + "</th>"; }).join("") + "</tr>" +
      cal.map(function (c) {
        return '<tr><th class="spn">' + esc(SPECIES[c.species] || c.species) + "</th>" + MONTHS.map(function (x, i) {
          var on = c.months.indexOf(i + 1) >= 0;
          return '<td class="' + (on ? "on" : "") + (i + 1 === curM ? " cur" : "") + '"><i></i></td>';
        }).join("") + "</tr>";
      }).join("") + "</table>" : "";
    var hz = (val(h, "hazards") || []).map(function (x) { return x.text; }).filter(Boolean);
    var vc = val(h, "vessel_class");
    var ah = areaHero(h);
    return {
      id: "hole:" + h.spot_id,
      kind: "hole",
      kindLabel: h.__parent ? "SUB-HOLE" : "HOLE",
      name: h.name,
      lat: h.lat,
      lon: h.lon,
      marineArea: area,
      heroUrl: ah ? ah.url : heroURL(h.lat, h.lon),
      heroSvg: ah ? ah.svg : "",
      meta: meta,
      answer: ans,
      answerTone: tone,
      nowLines: nowLines,
      fish: fishSpec,
      recon: {
        outline: outlineText(h),
        fish: hasFish(h) ? { text: h.fish_water.km2 + " km² · " + (h.fish_water_source || "") } : null,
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

  function open(id) {
    return load().then(function () {
      var h = byId[id];
      if (!h || !window.SalishOpenCard) return;
      if (window.SalishRecon) {
        window.SalishRecon.open(reconSpec(h), [h.lon, h.lat]);
      } else {
        window.SalishOpenCard(card(h), [h.lon, h.lat]);
        var el = document.getElementById("card");
        if (el) wire(el, h);
      }
      openId = id;
      select(h);
      fit(h);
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
  function fit(h, extra) {  // extra: a [W, S, E, N] box to keep in view as well
    var m = map;
    if (!m || !m.fitBounds) return;
    var b = holeBox(h);
    if (!h.__parent && !h.bbox) (h.sub_holes || []).forEach(function (x) { var c = holeBox(x); b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])]; });
    if (extra) b = [Math.min(b[0], extra[0]), Math.min(b[1], extra[1]), Math.max(b[2], extra[2]), Math.max(b[3], extra[3])];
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
  function hasFish(h) { return !!(h.fish_water && h.fish_water.km2); }
  // How the outline was made, in a few words, from footprint_origin (data/hotspots/SCHEMA.md).
  function outlineMethod(h) {
    var o = h.footprint_origin || {}, ft = o.band_ft ? o.band_ft[0] + "–" + o.band_ft[1] + " ft" : "";
    if (o.method === "enc_seaare") return "charted, NOAA ENC sea area " + (o.names || []).map(function (n) { return "'" + n + "'"; }).join(" and ") + " as the chart draws it";
    if (o.method === "enc_depth_areas") return "charted, traced by hand from NOAA ENC depth areas";
    if (o.method === "bluetopo_piece") return "from BlueTopo, one connected piece of " + ft + " around this hole's pin";
    if (o.method === "bluetopo_feature") return "from BlueTopo, the one connected piece of " + ft + " that holds the pin";
    return h.footprint_method;
  }
  // The card's one line about the outline: how big, and how it was made.
  function outlineText(h) {
    if (!h.footprint) return h.approx_radius_nm ? "none surveyed; the dashed ring marks an approximate area (" + h.approx_radius_nm + " nm)" : "";
    return (h.footprint_area_km2 ? h.footprint_area_km2 + " km²: " : "") + outlineMethod(h);
  }
  // One outline per open card: the named feature itself. A sub-hole's card shows that sub-hole's
  // own outline; one without an outline shows its complex's.
  function selFeatures(h) {
    var x = h.footprint || h.approx_radius_nm ? h : top(h), feats = [];
    if (x.footprint && x.footprint.coordinates) feats.push({ type: "Feature", properties: { kind: fpKind(x), on: 1 }, geometry: x.footprint });
    else if (x.approx_radius_nm) feats.push({ type: "Feature", properties: { kind: "approx", on: 1 }, geometry: { type: "LineString", coordinates: circle(x.lon, x.lat, x.approx_radius_nm, 48) } });
    return { type: "FeatureCollection", features: feats };
  }
  function select(h) {
    var m = map;
    if (!m) return;
    if (fish.on && (!h || fish.on !== h.spot_id)) fishOff();  // fish water goes with the card that asked for it
    ensureSel(m);
    var s = m.getSource(SEL);
    if (s) s.setData(h ? selFeatures(h) : { type: "FeatureCollection", features: [] });
  }
  function isLight() { return document.documentElement.dataset.theme === "light"; }
  function applyTheme() {
    if (!map) return;
    var light = isLight(), line = light ? "#147566" : "#2E9C8A";
    if (map.getLayer("hs-area")) {
      map.setPaintProperty("hs-area", "line-color", line);
      map.setPaintProperty("hs-area", "line-opacity", ["interpolate", ["linear"], ["zoom"], 11, light ? 0.34 : 0.18, 13, light ? 0.52 : 0.3]);
    }
    ["hs-sel-line", "hs-sel-afp", "hs-sel-approx"].forEach(function (id) {
      if (map.getLayer(id)) map.setPaintProperty(id, "line-color", line);
    });
    if (map.getLayer("hs-sel-fill")) map.setPaintProperty("hs-sel-fill", "fill-color", light ? "#1D7F70" : "#5FB3A3");
    if (map.getLayer("hs-fw-line")) {
      map.updateImage(HATCH, hatchImage(line));
      map.setPaintProperty("hs-fw-line", "line-color", line);
      map.setPaintProperty("hs-fw-label", "text-color", light ? "#0F141A" : "#E8EDF2");
      map.setPaintProperty("hs-fw-label", "text-halo-color", light ? "#fff" : "#0F141A");
    }
  }
  // Fish water: hatched, on only from the card's button, off with that card (or when the next card opens).
  function hatchImage(line) {
    var c = document.createElement("canvas"), n = 12;  // one diagonal per 12 px tile: the lines sit about 8 px apart
    c.width = c.height = n * 2;
    var x = c.getContext("2d");
    x.scale(2, 2);
    x.strokeStyle = line;
    x.lineWidth = 1.2;
    x.beginPath();
    x.moveTo(0, n);
    x.lineTo(n, 0);
    x.stroke();
    return x.getImageData(0, 0, c.width, c.height);
  }
  function ensureFish(m) {
    if (m.getLayer("hs-fw-line")) return;
    var line = isLight() ? "#147566" : "#2E9C8A", ink = isLight() ? "#0F141A" : "#E8EDF2", paper = isLight() ? "#fff" : "#0F141A";
    m.addImage(HATCH, hatchImage(line), { pixelRatio: 2 });
    m.addSource(FISH, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    var under = ["hs-sel-fill", "hs-cl", "hs-sub-pt", "hs-pt"].filter(function (id) { return m.getLayer(id); })[0];  // under the outline and the pins
    m.addLayer({ id: "hs-fw-fill", type: "fill", source: FISH, filter: ["==", ["get", "kind"], "water"], paint: { "fill-pattern": HATCH, "fill-opacity": 0.9 } }, under);
    m.addLayer({ id: "hs-fw-line", type: "line", source: FISH, filter: ["==", ["get", "kind"], "water"], paint: { "line-color": line, "line-width": 1, "line-opacity": 0.8 } }, under);
    m.addLayer({ id: "hs-fw-label", type: "symbol", source: FISH, filter: ["==", ["get", "kind"], "label"],
      layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-padding": 8 },
      paint: { "text-color": ink, "text-halo-color": paper, "text-halo-width": 1.2 } }, under);
  }
  function boxOf(gj) {  // [W, S, E, N] of a geometry's outer rings, or null
    var b = null, polys = gj.type === "Polygon" ? [gj.coordinates] : gj.coordinates;
    polys.forEach(function (p) { p[0].forEach(function (c) { b = b ? [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])] : [c[0], c[1], c[0], c[1]]; }); });
    return b;
  }
  function fishOff() {
    var b = fish.button;
    fish.on = null;
    fish.button = null;
    if (b) { b.textContent = "Show fish water"; b.setAttribute("aria-pressed", "false"); }
    if (map && map.getLayer("hs-fw-line")) map.getSource(FISH).setData({ type: "FeatureCollection", features: [] });
  }
  function fishToggle(h, btn) {
    var m = map, url = "./data/fish_water.json";
    if (!m) return;
    if (fish.on === h.spot_id) return fishOff();
    fishOff();
    ensureFish(m);
    fish.on = h.spot_id;
    fish.button = btn;
    btn.textContent = "Hide fish water";
    btn.setAttribute("aria-pressed", "true");
    fish.loading = fish.loading || (window.fetchOnce ? window.fetchOnce(url) : fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }))
      .then(function (d) { fish.data = (d && d.spots) || {}; return fish.data; }, function (e) { fish.loading = null; throw e; });
    fish.loading.then(function (spots) {
      if (fish.on !== h.spot_id) return;  // the card changed while it loaded
      var s = spots[h.spot_id], feats = [];
      if (s && s.geometry) feats.push({ type: "Feature", properties: { kind: "water" }, geometry: s.geometry });
      if (s && s.geometry && s.label_at && s.label) feats.push({ type: "Feature", properties: { kind: "label", label: s.label }, geometry: { type: "Point", coordinates: s.label_at } });
      if (!feats.length) { fish.on = null; btn.textContent = "No fish water here"; btn.setAttribute("aria-pressed", "false"); return; }
      m.getSource(FISH).setData({ type: "FeatureCollection", features: feats });
      var fb = boxOf(s.geometry), vb = m.getBounds && m.getBounds();  // water beyond the view: bring it in, with the spot
      if (fb && vb && m.fitBounds && !(vb.contains([fb[0], fb[1]]) && vb.contains([fb[2], fb[3]]))) fit(h, fb);
    }).catch(function () {
      if (fish.on !== h.spot_id) return;
      fish.on = null; btn.textContent = "Fish water needs a connection"; btn.setAttribute("aria-pressed", "false");
    });
  }
  function ensureSel(m) {
    if (m.getSource(SEL)) return;
    var light = isLight(), line = light ? "#147566" : "#2E9C8A";
    m.addSource(SEL, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    // App teal reads on both the light NOAA chart and the dark basemap; the selected area is stronger, the other parts of the complex stay faint.
    m.addLayer({ id: "hs-sel-fill", type: "fill", source: SEL, filter: ["in", ["get", "kind"], ["literal", ["fp", "afp"]]],
      paint: { "fill-color": light ? "#1D7F70" : "#5FB3A3", "fill-opacity": ["case", ["==", ["get", "on"], 1], 0.18, 0.07] } });
    m.addLayer({ id: "hs-sel-line", type: "line", source: SEL, filter: ["==", ["get", "kind"], "fp"],
      paint: { "line-color": line, "line-width": ["case", ["==", ["get", "on"], 1], 1.8, 1], "line-opacity": ["case", ["==", ["get", "on"], 1], 0.9, 0.5] } });
    m.addLayer({ id: "hs-sel-afp", type: "line", source: SEL, filter: ["==", ["get", "kind"], "afp"],
      paint: { "line-color": line, "line-width": ["case", ["==", ["get", "on"], 1], 1.8, 1], "line-opacity": ["case", ["==", ["get", "on"], 1], 0.9, 0.5], "line-dasharray": [2, 2] } });
    m.addLayer({ id: "hs-sel-approx", type: "line", source: SEL, filter: ["==", ["get", "kind"], "approx"],
      paint: { "line-color": line, "line-width": ["case", ["==", ["get", "on"], 1], 1.8, 1.1], "line-opacity": ["case", ["==", ["get", "on"], 1], 0.9, 0.45], "line-dasharray": [2, 2] } });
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
    m.addSource(SRC, { type: "geojson", data: fc[0], cluster: true, clusterRadius: 36, clusterMaxZoom: 8, attribution: "Holes: NOAA ENC, NOAA OCS BlueTopo, WDFW; tactics cited in each card" });
    m.addSource(SUB, { type: "geojson", data: fc[1] });
    m.addSource(AREA, { type: "geojson", data: areasFC() });
    var vis = wanted() ? "visible" : "none";
    var light = isLight();
    // Faint area outlines only: no fill, no labels on the water (DESIGN.md).
    m.addLayer({ id: "hs-area", type: "line", source: AREA, minzoom: 11, filter: ["==", ["get", "sub"], 0], layout: { visibility: vis },
      paint: { "line-color": light ? "#147566" : "#2E9C8A", "line-width": 1, "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, light ? 0.34 : 0.18, 13, light ? 0.52 : 0.3] } });
    m.addLayer({ id: "hs-cl", type: "circle", source: SRC, filter: ["has", "point_count"], layout: { visibility: vis },
      paint: { "circle-color": "rgba(17,23,30,.88)", "circle-stroke-color": "rgba(255,255,255,.85)", "circle-stroke-width": 1.5, "circle-radius": 12 } });
    m.addLayer({ id: "hs-cn", type: "symbol", source: SRC, filter: ["has", "point_count"],
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": "#fff" } });
    m.addLayer({ id: "hs-sub-pt", type: "circle", source: SUB, minzoom: 11.5, layout: { visibility: vis },
      paint: { "circle-color": "rgba(17,23,30,.6)", "circle-stroke-color": "rgba(255,255,255,.8)", "circle-stroke-width": 1.2, "circle-radius": 4 } });
    m.addLayer({ id: "hs-pt", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis },
      paint: { "circle-color": "rgba(17,23,30,.88)", "circle-stroke-color": "rgba(255,255,255,.9)", "circle-stroke-width": 1.5, "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 4.5, 12, 6.5] } });
    m.addLayer({ id: "hs-dot", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis },
      paint: { "circle-color": "#fff", "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 1.4, 12, 2] } });
    // Invisible touch targets (about 40 px).
    m.addLayer({ id: "hs-hit", type: "circle", source: SRC, filter: ["!", ["has", "point_count"]], layout: { visibility: vis }, paint: { "circle-radius": 20, "circle-color": "#000", "circle-opacity": 0.01 } });
    m.addLayer({ id: "hs-sub-hit", type: "circle", source: SUB, minzoom: 11.5, layout: { visibility: vis }, paint: { "circle-radius": 16, "circle-color": "#000", "circle-opacity": 0.01 } });
    var tl = window.SalishTapLayers = window.SalishTapLayers || [];
    HIT.forEach(function (l) { if (tl.indexOf(l) < 0) tl.push(l); });
    ["hs-hit", "hs-sub-hit"].forEach(function (l) {
      m.on("click", l, function (e) {
        // A sub-hole ring wins over its complex pin when both are under the finger.
        var f = m.queryRenderedFeatures(e.point, { layers: ["hs-sub-hit"].filter(function (x) { return m.getLayer(x); }) })[0] || (e.features && e.features[0]);
        if (f && f.properties && f.properties.id) open(f.properties.id);
      });
    });
    m.on("click", "hs-cl", function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      Promise.resolve(m.getSource(SRC).getClusterExpansionZoom(f.properties.cluster_id)).then(function (z) { m.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.5, 14), duration: 600 }); }).catch(function () {});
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
    var placesList = panel.querySelector('[data-group="places"] .ly-list') || panel.querySelector('[data-group="fish"] .ly-list');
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
          var inp = document.querySelector(".ds input");
          if (inp && window.SalishSearch && refreshQ != null && inp.value === refreshQ) window.SalishSearch.open(inp.value);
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
      var ansEl = cardEl.querySelector("[data-rb-answer]");
      if (ansEl) {
        var st = status(h);
        ansEl.textContent = st.text || ansEl.textContent;
      }
    };
    if (window.SalishTime) window.SalishTime.onChange(refresh);
    window.addEventListener("salish:predictions", refresh);
    window.addEventListener("salish:card-resize", function () {
      if (openId && byId[openId] && cardEl && !cardEl.hidden) fit(byId[openId]);
    });
    window.addEventListener("salish:theme", applyTheme);
    setInterval(refresh, 60000);
  }
  if (window.SalishReady) start();
  else window.addEventListener("salish:ready", start);

  window.SalishHotspots = { open: open, list: function () { return data ? data.spots : []; }, setVisible: setVisible, load: load,
    toggleFishWater: function (id, btn) { var h = byId[id]; if (h) fishToggle(h, btn); } };
})();
