// SalishTides "Why today?" strip for beginners — inside spot, station, hole,
// lake and river cards only (never on the map).
//
// Shows ONLY measured or official facts for that spot and viewed day, each with
// its source:
//   - Fish present (WDFW run calendar / WDFW stocking dates / hole calendar)
//   - Slack windows and long low-movement stands (NOAA CO-OPS tide & current predictions)
//   - First light / last light (NOAA solar calculation for this spot & day)
//   - Water temp and wind / NWS advisory (NOAA NDBC / CO-OPS / USGS / NWS with "as of" time)
//   - Wind against tide (computed from wind direction + NOAA current direction)
//
// Strict exclusions:
//   - NO moon / solunar
//   - NO forum tips
//   - NO unvalidated "good/bad day" score — loads validated WA creel factors
//     from ./data/good_day_factors.json ONLY when validated === true with an
//     explicit effect_size.
(function () {
  "use strict";

  var HOUR = 3600000;
  var DAY = 86400000;
  var RAD = Math.PI / 180;
  var DEG = 180 / Math.PI;
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var SPECIES_NAME = {
    chinook: "Chinook", coho: "Coho", pink: "Pink", chum: "Chum", sockeye: "Sockeye",
    halibut: "Halibut", lingcod: "Lingcod", crab: "Dungeness crab", squid: "Squid",
    steelhead: "Steelhead", cutthroat: "Cutthroat", trout: "Trout", kokanee: "Kokanee",
    bass: "Bass", perch: "Perch", walleye: "Walleye", crappie: "Crappie", catfish: "Catfish",
    "rainbow-trout": "Rainbow trout", "tiger-muskie": "Tiger muskie"
  };

  var marineAreas = null;
  var validatedDoc = null;
  var activeCard = null; // { el, lat, lon, seq }
  var renderSeq = 0;

  // ---- styles (self-contained, >= 12 px everywhere) ----
  if (!document.getElementById("why-today-css")) {
    var css = document.createElement("style");
    css.id = "why-today-css";
    css.textContent = [
      ".wt-strip{margin:10px 0 10px;padding:10px 12px;border-radius:12px;background:rgba(95,179,163,.08);border:1px solid rgba(95,179,163,.26);color:var(--text)}",
      ".wt-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 6px}",
      ".wt-title{margin:0;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#9FD3C7}",
      ".wt-day{font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap}",
      ".wt-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}",
      ".wt-item{display:flex;align-items:flex-start;gap:8px;min-width:0;font-size:13px;line-height:1.4}",
      ".wt-dot{flex:none;width:7px;height:7px;margin-top:6px;border-radius:50%;background:var(--teal)}",
      ".wt-item.warn .wt-dot{background:var(--ebb)}",
      ".wt-item.alert .wt-dot{background:#F26A5E}",
      ".wt-item.fact .wt-dot{background:#62C6EA}",
      ".wt-copy{flex:1;min-width:0;overflow-wrap:break-word}",
      ".wt-text{display:block;color:var(--text);font-size:13px;line-height:1.4}",
      ".wt-text b{font-weight:650;color:#fff}",
      ".wt-src{display:block;margin-top:1px;font-size:12px;line-height:1.35;color:var(--muted)}",
      ".wt-src a{color:var(--teal);text-decoration:underline}"
    ].join("\n");
    document.head.appendChild(css);
  }

  // ---- helpers ----
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function isLive() { return !window.SalishTime || window.SalishTime.live(); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function compass(deg) { return deg == null || !isFinite(deg) ? "" : COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]; }
  function angDiff(a, b) { return Math.abs(((a - b) % 360 + 540) % 360 - 180); }
  function km(lat1, lon1, lat2, lon2) {
    var x = (lon2 - lon1) * RAD * Math.cos((lat1 + lat2) / 2 * RAD);
    var y = (lat2 - lat1) * RAD;
    return Math.sqrt(x * x + y * y) * 6371;
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function ptParts(ms) {
    if (window.SalishTime && window.SalishTime.pt) return window.SalishTime.pt(ms);
    var p = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
    var m = p.match(/(\d+)\/(\d+)\/(\d+),\s*(\d+):(\d+)/);
    return m ? { y: +m[3], m: +m[1], d: +m[2], h: +m[4] % 24, mi: +m[5] } : { y: 2026, m: 1, d: 1, h: 12, mi: 0 };
  }
  function fromPT(y, m, d, h, mi) {
    if (window.SalishTime && window.SalishTime.fromPT) return window.SalishTime.fromPT(y, m, d, h, mi);
    return Date.UTC(y, m - 1, d, (h || 0) + 8, mi || 0);
  }
  function ptClock(t) {
    return new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  }
  function ptStamp(t) {
    var ms = typeof t === "number" ? t : Date.parse(t);
    if (!isFinite(ms)) return "";
    var p = ptParts(ms), ref = ptParts(Date.now());
    var same = p.y === ref.y && p.m === ref.m && p.d === ref.d;
    var opt = { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" };
    if (!same) { opt.month = "short"; opt.day = "numeric"; }
    return new Date(ms).toLocaleString("en-US", opt) + " PT";
  }
  function isoDay(ms) {
    var p = ptParts(ms);
    return p.y + "-" + (p.m < 10 ? "0" : "") + p.m + "-" + (p.d < 10 ? "0" : "") + p.d;
  }
  function dayDiff(isoA, isoB) {
    var a = String(isoA).split("-"), b = String(isoB).split("-");
    return Math.round((Date.UTC(+a[0], +a[1] - 1, +a[2]) - Date.UTC(+b[0], +b[1] - 1, +b[2])) / DAY);
  }
  function shortDate(iso) {
    var p = String(iso).split("-");
    if (p.length !== 3) return iso;
    return MONTH_SHORT[+p[1] - 1] + " " + (+p[2]);
  }
  function fmtHours(h) {
    var r = Math.round(h * 10) / 10;
    return (Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1)) + " h";
  }

  // ---- NOAA solar calculation (first light / sunrise / sunset / last light) ----
  // Standard NOAA ESRL / Meeus solar position equations with two-pass refinement.
  function solarAt(jd) {
    var T = (jd - 2451545.0) / 36525.0;
    var L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
    if (L0 < 0) L0 += 360;
    var M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    var e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    var C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
      Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) +
      Math.sin(3 * M * RAD) * 0.000289;
    var trueLong = L0 + C;
    var omega = 125.04 - 1934.136 * T;
    var lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
    var obliq0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    var obliq = obliq0 + 0.00256 * Math.cos(omega * RAD);
    var decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(lambda * RAD));
    var yv = Math.tan((obliq / 2) * RAD);
    yv = yv * yv;
    var eqTime = 4 * DEG * (
      yv * Math.sin(2 * L0 * RAD) -
      2 * e * Math.sin(M * RAD) +
      4 * e * yv * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) -
      0.5 * yv * yv * Math.sin(4 * L0 * RAD) -
      1.25 * e * e * Math.sin(2 * M * RAD)
    );
    return { decl: decl, eqTime: eqTime };
  }
  function solarEvent(y, m, d, lat, lon, zenithDeg, isRise) {
    // Anchor at local solar noon on Pacific date (y, m, d) (~20:00 UTC in WA).
    var dayUTC0 = Date.UTC(y, m - 1, d, 0, 0, 0);
    var guessMs = dayUTC0 + (720 - 4 * lon) * 60000;
    var ms = guessMs;
    for (var pass = 0; pass < 2; pass++) {
      var s = solarAt(ms / DAY + 2440587.5);
      var cosHA = Math.cos(zenithDeg * RAD) / (Math.cos(lat * RAD) * Math.cos(s.decl)) - Math.tan(lat * RAD) * Math.tan(s.decl);
      if (!isFinite(cosHA) || cosHA < -1 || cosHA > 1) return null;
      var haDeg = Math.acos(cosHA) * DEG;
      var utcMin = 720 - 4 * lon - s.eqTime + (isRise ? -4 * haDeg : 4 * haDeg);
      ms = dayUTC0 + utcMin * 60000;
    }
    return ms;
  }
  function sunTimes(lat, lon, viewMs) {
    var p = ptParts(viewMs);
    var firstLight = solarEvent(p.y, p.m, p.d, lat, lon, 96.0, true);
    var sunrise = solarEvent(p.y, p.m, p.d, lat, lon, 90.833, true);
    var sunset = solarEvent(p.y, p.m, p.d, lat, lon, 90.833, false);
    var lastLight = solarEvent(p.y, p.m, p.d, lat, lon, 96.0, false);
    if (!sunrise || !sunset) return null;
    return { firstLight: firstLight, sunrise: sunrise, sunset: sunset, lastLight: lastLight };
  }

  // ---- Marine Area point-in-polygon (./data/marine_areas.geojson) ----
  function inRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function inPoly(lon, lat, rings) {
    if (!rings || !rings.length || !inRing(lon, lat, rings[0])) return false;
    for (var i = 1; i < rings.length; i++) if (inRing(lon, lat, rings[i])) return false;
    return true;
  }
  function marineAreaAt(lat, lon) {
    if (!marineAreas || !Array.isArray(marineAreas.features)) return null;
    for (var i = 0; i < marineAreas.features.length; i++) {
      var f = marineAreas.features[i], g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon" && inPoly(lon, lat, g.coordinates)) return f.properties;
      if (g.type === "MultiPolygon") {
        for (var k = 0; k < g.coordinates.length; k++) {
          if (inPoly(lon, lat, g.coordinates[k])) return f.properties;
        }
      }
    }
    return null;
  }

  // ---- Card context identification ----
  function detectCard(el, lat, lon) {
    var chipEl = el.querySelector(".hero .chip");
    var titleEl = el.querySelector(".hero h3");
    var subEl = el.querySelector(".body .sub");
    var chip = chipEl ? chipEl.textContent.trim().toUpperCase() : "";
    var title = titleEl ? titleEl.textContent.trim() : "";
    var sub = subEl ? subEl.textContent.trim() : "";

    var kind = "spot";
    var fresh = false;
    if (chip === "LAKE" || chip === "STOCKED LAKE") { kind = "lake"; fresh = true; }
    else if (chip === "RIVER" || chip === "STOCKED RIVER") { kind = "river"; fresh = true; }
    else if (chip === "HOLE" || chip === "SUB-HOLE") { kind = "hole"; }
    else if (chip === "FLOOD" || chip === "EBB" || chip === "SLACK" || chip === "NO DATA") { kind = "station"; }
    else if (chip === "WIND") { kind = "wind"; }
    else if (chip === "LAUNCH" || chip === "PIER" || chip === "BEACH") { kind = "spot"; }
    else if (el.querySelector(".wpin,.st-pin,.wc,.cx-slot")) {
      kind = el.querySelector(".wpin.river") ? "river" : "lake";
      fresh = true;
    }

    var ctx = { el: el, lat: lat, lon: lon, chip: chip, title: title, sub: sub, kind: kind, fresh: fresh, marineArea: null, hole: null, water: null, currentStation: null };

    // Match hole metadata
    if (kind === "hole" && window.SalishHotspots && window.SalishHotspots.list) {
      var nt = norm(title), bestH = null, bestD = Infinity;
      (window.SalishHotspots.list() || []).forEach(function (s) {
        [s].concat(s.sub_holes || []).forEach(function (h) {
          var d = km(lat, lon, h.lat, h.lon);
          var score = (norm(h.name) === nt ? 0 : 5) + d;
          if (score < bestD) { bestD = score; bestH = { h: h, parent: h === s ? null : s }; }
        });
      });
      if (bestH && bestD < 8) {
        ctx.hole = bestH.h;
        ctx.holeParent = bestH.parent;
        ctx.marineArea = bestH.h.marine_area || (bestH.parent && bestH.parent.marine_area) || null;
      }
    }

    // Match river/lake metadata
    if (fresh && window.SalishWaters && window.SalishWaters.waters) {
      var ntw = norm(title), bestW = null, bestWD = Infinity;
      (window.SalishWaters.waters() || []).forEach(function (w) {
        var exact = norm(w.name) === ntw;
        var d = w.lat != null ? km(lat, lon, w.lat, w.lon) : 999;
        if (exact && d < 25) { bestW = w; bestWD = 0; }
        else if (d < 2 && d < bestWD) { bestW = w; bestWD = d; }
      });
      ctx.water = bestW;
    }

    // Match Marine Area for saltwater cards
    if (!fresh) {
      if (!ctx.marineArea) {
        var m = sub.match(/Marine Area\s+([0-9]+(?:-[0-9]+)?)/i);
        if (m) ctx.marineArea = m[1];
      }
      if (!ctx.marineArea) {
        var poly = marineAreaAt(lat, lon);
        if (poly && poly.area) ctx.marineArea = String(poly.area);
      }
    }

    return ctx;
  }

  // ---- 1. Fish present (run calendar / stocking dates) ----
  function hasOfficialSource(sources) {
    if (!Array.isArray(sources) || !sources.length) return false;
    return sources.some(function (s) { return s && s.kind !== "forum"; });
  }
  function runMatchesArea(run, area) {
    if (!area || !Array.isArray(run.where)) return false;
    var base = String(area).split("-")[0];
    var reExact = new RegExp("\\bMarine Area\\s+" + String(area).replace("-", "\\-") + "\\b", "i");
    var reBase = new RegExp("\\bMarine Area\\s+" + base + "\\b", "i");
    return run.where.some(function (w) {
      if (reExact.test(w) || reBase.test(w)) return true;
      if (base === "13" && /South Sound/i.test(w)) return true;
      if (base === "12" && /Hood Canal/i.test(w)) return true;
      if (base === "9" && /Admiralty Inlet/i.test(w)) return true;
      if (base === "7" && /San Juan/i.test(w)) return true;
      return false;
    });
  }
  function matchStockedWater(title, lat, lon) {
    var S = window.SalishStocking;
    if (!S || !S.waters) return null;
    var nt = norm(title), list = S.waters() || [], best = null, bestD = Infinity;
    list.forEach(function (w) {
      var exact = norm(w.name) === nt || norm(w.wdfw_name) === nt;
      var d = w.lat != null && w.lon != null ? km(lat, lon, w.lat, w.lon) : 999;
      if (exact && d < 15) { best = w; bestD = 0; }
      else if (d < 1.5 && d < bestD) { best = w; bestD = d; }
    });
    return best;
  }
  function fishPresentRows(ctx, viewMs) {
    var rows = [];
    var p = ptParts(viewMs), month = p.m, year = p.y, monName = MONTH_NAMES[month - 1];

    // Freshwater: stocking + waters calendar
    if (ctx.fresh) {
      var sw = matchStockedWater(ctx.title, ctx.lat, ctx.lon);
      if (sw && Array.isArray(sw.plants) && sw.plants.length) {
        var today = isoDay(viewMs);
        var past = sw.plants.filter(function (pl) { return pl.date && dayDiff(today, pl.date) >= 0; });
        if (past.length) {
          var latest = past[0];
          var ago = dayDiff(today, latest.date);
          var agoWord = ago === 0 ? "today" : ago === 1 ? "yesterday" : ago + " days ago";
          var recentTotal = past.filter(function (pl) { return dayDiff(today, pl.date) <= 30; });
          var count30 = recentTotal.reduce(function (a, x) { return a + (x.count || 0); }, 0);
          var text = "<b>Stocked " + esc(agoWord) + ":</b> " + esc(num(latest.count)) + " " + esc(latest.species || latest.species_type || "fish") + " on " + esc(shortDate(latest.date));
          if (recentTotal.length > 1) text += " (" + esc(num(count30)) + " total in last 30 days)";
          rows.push({ cls: "", text: text, src: "WDFW Fish Plants via data.wa.gov · preliminary" });
        }
      }
      if (ctx.water && Array.isArray(ctx.water.runs)) {
        var activeW = ctx.water.runs.filter(function (r) {
          if (r.odd_years_only && year % 2 === 0) return false;
          if (!hasOfficialSource(r.sources)) return false;
          return (r.months || []).some(function (x) { return x.m === month && x.s > 0; });
        }).sort(function (a, b) {
          var sa = (a.months.filter(function (x) { return x.m === month; })[0] || { s: 0 }).s;
          var sb = (b.months.filter(function (x) { return x.m === month; })[0] || { s: 0 }).s;
          return sb - sa;
        });
        if (activeW.length) {
          var names = activeW.slice(0, 3).map(function (r) {
            var st = (r.months.filter(function (x) { return x.m === month; })[0] || { s: 0 }).s;
            return r.name + (st === 3 ? " (peak)" : "");
          });
          rows.push({
            cls: "",
            text: "<b>Fish on calendar (" + esc(monName) + "):</b> " + esc(names.join(", ")) + " — check WDFW rules",
            src: "WDFW / waters run calendar"
          });
        } else if (!rows.length) {
          rows.push({
            cls: "",
            text: "<b>Fish calendar (" + esc(monName) + "):</b> no runs listed for this month — check WDFW rules",
            src: "WDFW / waters run calendar"
          });
        }
      }
      return rows;
    }

    // Saltwater hole: hole species_calendar first, then Marine Area salmon runs
    var listed = [];
    if (ctx.hole) {
      var cal = (ctx.hole.species_calendar && ctx.hole.species_calendar.length) ? ctx.hole.species_calendar : (ctx.holeParent && ctx.holeParent.species_calendar) || [];
      cal.forEach(function (c) {
        var odd = /^pink-/.test(c.run || "") || /odd years/i.test(c.note || "");
        if (odd && year % 2 === 0) return;
        if (Array.isArray(c.months) && c.months.indexOf(month) >= 0) {
          var label = SPECIES_NAME[c.species] || c.species;
          if (listed.indexOf(label) < 0) listed.push(label);
        }
      });
    }

    // Saltwater runs from SalishRuns for this Marine Area
    var R = window.SalishRuns;
    var areaRuns = [];
    if (R && R.runs && ctx.marineArea) {
      (R.runs() || []).forEach(function (r) {
        if (r.odd_years_only && year % 2 === 0) return;
        if (!hasOfficialSource(r.sources)) return;
        if (!runMatchesArea(r, ctx.marineArea)) return;
        var hit = (r.months || []).filter(function (x) { return x.m === month && x.s > 0; })[0];
        if (hit) areaRuns.push({ name: r.name, strength: hit.s });
      });
      areaRuns.sort(function (a, b) { return b.strength - a.strength; });
    }

    if (listed.length) {
      rows.push({
        cls: "",
        text: "<b>Fish on this hole's calendar (" + esc(monName) + "):</b> " + esc(listed.join(", ")) + " — verify WDFW open days",
        src: "WDFW / cited hole calendar" + (ctx.marineArea ? " · Area " + ctx.marineArea : "")
      });
    } else if (areaRuns.length) {
      var runNames = areaRuns.slice(0, 3).map(function (r) { return r.name + (r.strength === 3 ? " (peak)" : ""); });
      rows.push({
        cls: "",
        text: "<b>Fish present in Area " + esc(ctx.marineArea) + " (" + esc(monName) + "):</b> " + esc(runNames.join(", ")) + " — verify WDFW rules",
        src: "WDFW Marine Area " + ctx.marineArea + " run calendar"
      });
    }
    return rows;
  }

  // ---- 2. Slack windows & long low-movement stands (NOAA CO-OPS) ----
  function nearestTideStation(lat, lon) {
    var P = window.SalishPredictions;
    if (!P || !P.tides) return null;
    var best = null;
    Object.keys(P.tides).forEach(function (id) {
      var t = P.tides[id];
      if (!t || t.status !== "ok" || !Array.isArray(t.events) || !t.events.length) return;
      var d = km(lat, lon, t.lat, t.lon);
      if (d <= 60 && (!best || d < best.km)) best = { id: id, km: d, st: t };
    });
    return best;
  }
  function nearestCurrentStation(ctx) {
    var P = window.SalishPredictions;
    if (!P || !P.currents) return null;
    // Hole specifies its verified nearest current station
    if (ctx.hole && ctx.hole.nearest_current_station && ctx.hole.nearest_current_station.id) {
      var ncs = ctx.hole.nearest_current_station;
      var stH = P.currents[ncs.id];
      if (stH && stH.status === "ok" && (ncs.distance_nm == null || ncs.distance_nm <= 15)) {
        return { id: ncs.id, km: (ncs.distance_nm || 0) * 1.852, st: stH };
      }
    }
    // Exact current station card or nearest within 28 km (~15 nm)
    var best = null;
    Object.keys(P.currents).forEach(function (id) {
      var st = P.currents[id];
      if (!st || st.status !== "ok" || st.lat == null) return;
      var d = km(ctx.lat, ctx.lon, st.lat, st.lon);
      if (d <= 28 && (!best || d < best.km)) best = { id: id, km: d, st: st };
    });
    return best;
  }
  function currentAtTime(st, t) {
    if (!st || !Array.isArray(st.events) || !st.events.length) return null;
    var ev = st.events, prev = null, nextSlack = null;
    var tMin = Date.parse(ev[0].time_utc), tMax = Date.parse(ev[ev.length - 1].time_utc);
    if (t < tMin - 6 * HOUR || t > tMax + 6 * HOUR) return null;
    for (var i = 0; i < ev.length; i++) {
      var et = Date.parse(ev[i].time_utc);
      if (et <= t) prev = ev[i];
      else if (!nextSlack && ev[i].type === "slack") nextSlack = ev[i];
    }
    var phase = "slack";
    if (prev) {
      if (prev.type === "flood" || prev.type === "ebb") phase = prev.type;
      else if (prev.label === "before flood") phase = "flood";
      else if (prev.label === "before ebb") phase = "ebb";
    }
    if (nextSlack && Date.parse(nextSlack.time_utc) - t < 20 * 60000) phase = "slack";
    var kt = null;
    var s = st.series_kt || [];
    for (var k = 1; k < s.length; k++) {
      var a = Date.parse(s[k - 1][0]), b = Date.parse(s[k][0]);
      if (t >= a && t <= b) { kt = Math.abs(s[k - 1][1] + (s[k][1] - s[k - 1][1]) * (t - a) / (b - a)); break; }
    }
    if (kt == null && prev) {
      var nextEv = ev.filter(function (e) { return Date.parse(e.time_utc) > t; })[0];
      if (nextEv) {
        var ta = Date.parse(prev.time_utc), tb = Date.parse(nextEv.time_utc);
        var va = prev.type === "slack" ? 0 : (prev.speed_kt || 0);
        var vb = nextEv.type === "slack" ? 0 : (nextEv.speed_kt || 0);
        var f = (1 - Math.cos(Math.PI * (t - ta) / Math.max(1, tb - ta))) / 2;
        kt = Math.abs(va + (vb - va) * f);
      }
    }
    var dir = phase === "flood" ? st.flood_dir_deg : phase === "ebb" ? st.ebb_dir_deg : null;
    return { phase: phase, kt: kt, dir: dir, nextSlack: nextSlack };
  }
  function findLongStand(events, dayStart, dayEnd) {
    var turns = (events || []).filter(function (e) { return e.type === "high" || e.type === "low"; });
    var bestStand = null;
    var smallest = null;
    var biggest = null;
    for (var i = 1; i < turns.length; i++) {
      var a = turns[i - 1], b = turns[i];
      var ta = Date.parse(a.time_utc), tb = Date.parse(b.time_utc);
      if (tb <= dayStart || ta >= dayEnd) continue;
      var swing1 = Math.abs(b.height_ft_mllw - a.height_ft_mllw);
      var hrs1 = (tb - ta) / HOUR;
      if (!smallest || swing1 < smallest.swing) smallest = { swing: swing1, hrs: hrs1, ta: ta, tb: tb };
      if (!biggest || swing1 > biggest.swing) biggest = { swing: swing1, hrs: hrs1, ta: ta, tb: tb };
      if (swing1 <= 4.0 && hrs1 >= 4.5) {
        var mid1 = ptParts((ta + tb) / 2).h;
        var cand1 = { swing: swing1, hrs: hrs1, ta: ta, tb: tb, daytime: mid1 >= 5 && mid1 <= 21 };
        if (!bestStand || (cand1.daytime && !bestStand.daytime) || (cand1.daytime === bestStand.daytime && (cand1.hrs > bestStand.hrs + 0.5 || (Math.abs(cand1.hrs - bestStand.hrs) <= 0.5 && cand1.swing < bestStand.swing)))) {
          bestStand = cand1;
        }
      }
      // Two-exchange low-movement stand (mixed Puget Sound tide, e.g. 3.1 ft swing over 9 h)
      if (i + 1 < turns.length) {
        var c = turns[i + 1];
        var tc = Date.parse(c.time_utc);
        if (tc > dayStart && ta < dayEnd) {
          var hi = Math.max(a.height_ft_mllw, b.height_ft_mllw, c.height_ft_mllw);
          var lo = Math.min(a.height_ft_mllw, b.height_ft_mllw, c.height_ft_mllw);
          var swing2 = hi - lo;
          var hrs2 = (tc - ta) / HOUR;
          if (swing2 <= 4.5 && hrs2 >= 7.0) {
            var mid2 = ptParts((ta + tc) / 2).h;
            var cand2 = { swing: swing2, hrs: hrs2, ta: ta, tb: tc, daytime: mid2 >= 5 && mid2 <= 21 };
            if (!bestStand || (cand2.daytime && !bestStand.daytime) || (cand2.daytime === bestStand.daytime && (cand2.hrs > bestStand.hrs + 0.5 || (Math.abs(cand2.hrs - bestStand.hrs) <= 0.5 && cand2.swing < bestStand.swing)))) {
              bestStand = cand2;
            }
          }
        }
      }
    }
    return { stand: bestStand, smallest: smallest, biggest: biggest };
  }
  function tideAndSlackRows(ctx, viewMs) {
    if (ctx.fresh) return { rows: [], cur: null, curSt: null, tideInfo: null };
    var p = ptParts(viewMs);
    var dayStart = fromPT(p.y, p.m, p.d, 0, 0);
    var dayEnd = fromPT(p.y, p.m, p.d, 23, 59) + 60000;
    var rows = [];
    var curMatch = nearestCurrentStation(ctx);
    var tideMatch = nearestTideStation(ctx.lat, ctx.lon);
    var curState = null;

    if (curMatch) {
      var st = curMatch.st;
      curState = currentAtTime(st, viewMs);
      var daySlacks = (st.events || []).filter(function (e) {
        var et = Date.parse(e.time_utc);
        return e.type === "slack" && et >= dayStart && et < dayEnd;
      });
      if (daySlacks.length) {
        var times = daySlacks.map(function (e) { return ptClock(Date.parse(e.time_utc)); });
        var nextNote = curState && curState.nextSlack ? " (next: " + ptClock(Date.parse(curState.nextSlack.time_utc)) + ", " + curState.nextSlack.label + ")" : "";
        rows.push({
          cls: "",
          text: "<b>Slack windows today:</b> " + esc(times.join(" · ")) + " PT" + esc(nextNote),
          src: "NOAA CO-OPS current predictions · " + st.spot
        });
      }
    }

    var standRes = null;
    if (tideMatch) {
      var ts = tideMatch.st;
      standRes = findLongStand(ts.events, dayStart, dayEnd);
      if (!curMatch) {
        var dayTurns = (ts.events || []).filter(function (e) {
          var et = Date.parse(e.time_utc);
          return (e.type === "high" || e.type === "low") && et >= dayStart && et < dayEnd;
        });
        if (dayTurns.length) {
          var turnTxt = dayTurns.map(function (e) {
            return (e.type === "high" ? "H " : "L ") + e.height_ft_mllw.toFixed(1) + " ft at " + ptClock(Date.parse(e.time_utc));
          });
          rows.push({
            cls: "",
            text: "<b>Tide turns today:</b> " + esc(turnTxt.join(" · ")) + " PT",
            src: "NOAA CO-OPS tide predictions · " + ts.name
          });
        }
      }
      if (standRes.stand) {
        var sd = standRes.stand;
        rows.push({
          cls: "fact",
          text: "<b>Long low-movement stand:</b> " + esc(sd.swing.toFixed(1)) + " ft swing over " + esc(fmtHours(sd.hrs)) + " (" + esc(ptClock(sd.ta)) + "–" + esc(ptClock(sd.tb)) + " PT)",
          src: "NOAA CO-OPS · " + ts.name + " tide"
        });
      } else if (standRes.smallest && standRes.biggest) {
        var sm = standRes.smallest, bg = standRes.biggest;
        rows.push({
          cls: "",
          text: "<b>Tide movement today:</b> smallest swing " + esc(sm.swing.toFixed(1)) + " ft over " + esc(fmtHours(sm.hrs)) + " (" + esc(ptClock(sm.ta)) + "–" + esc(ptClock(sm.tb)) + " PT); biggest " + esc(bg.swing.toFixed(1)) + " ft",
          src: "NOAA CO-OPS · " + ts.name + " tide"
        });
      }
    }
    return { rows: rows, cur: curState, curMatch: curMatch, tideMatch: tideMatch, standRes: standRes };
  }

  // ---- 3. First light / last light ----
  function lightRow(lat, lon, viewMs) {
    var s = sunTimes(lat, lon, viewMs);
    if (!s) return null;
    var parts = [];
    if (s.firstLight) parts.push("First light " + ptClock(s.firstLight) + " (sunrise " + ptClock(s.sunrise) + ")");
    else parts.push("Sunrise " + ptClock(s.sunrise));
    if (s.lastLight) parts.push("Sunset " + ptClock(s.sunset) + " (last light " + ptClock(s.lastLight) + ")");
    else parts.push("Sunset " + ptClock(s.sunset));
    return {
      cls: "",
      text: "<b>Daylight:</b> " + esc(parts.join(" · ")) + " PT",
      src: "NOAA solar calculation for this spot"
    };
  }

  // ---- 4. Water temp (NOAA NDBC / CO-OPS / USGS; live/today only) ----
  function waterTempRow(ctx, viewMs) {
    var C = window.SalishConditions;
    if (!C) return null;
    if (!isLive() && isoDay(viewMs) !== isoDay(Date.now())) return null;
    if (ctx.fresh) {
      if (ctx.kind === "river" && ctx.water && C.riverFor) {
        var rf = C.riverFor(ctx.water.id);
        if (!rf || !rf.gauge || rf.gauge.status !== "ok") return null;
        var g = rf.gauge, rd = g.readings || {}, f = rd.flow_cfs, t = rd.water_temp_c;
        var latest = [f, t].filter(function (x) { return x && x.value != null && x.observed_utc; }).sort(function (a, b) { return Date.parse(b.observed_utc) - Date.parse(a.observed_utc); })[0];
        if (!latest || (Date.now() - Date.parse(latest.observed_utc)) > 24 * HOUR) return null;
        var bits = [];
        if (t && t.value != null) {
          var tf = t.value_f != null ? Math.round(t.value_f) : Math.round(t.value * 9 / 5 + 32);
          bits.push(tf + "°F (" + t.value.toFixed(1) + "°C) water");
        }
        if (f && f.value != null) {
          var tr = g.trend_24h && g.trend_24h.direction ? " (" + g.trend_24h.direction + (g.trend_24h.change_pct != null && g.trend_24h.direction !== "steady" ? " " + Math.abs(Math.round(g.trend_24h.change_pct)) + "% in 24 h" : "") + ")" : "";
          bits.push(num(Math.round(f.value)) + " cfs" + tr);
        }
        if (!bits.length) return null;
        return {
          cls: "",
          text: "<b>River gauge:</b> " + esc(bits.join(" · ")),
          src: "USGS " + String(g.name || "").replace(/,\s*WA$/i, "") + " · as of " + ptStamp(latest.observed_utc)
        };
      }
      return null;
    }
    if (!C.seaTempNear) return null;
    var near = C.seaTempNear(ctx.lat, ctx.lon);
    if (!near || !near.st || near.st.water_temp_c == null || !near.st.observed_utc) return null;
    if (Date.now() - Date.parse(near.st.observed_utc) > 24 * HOUR) return null;
    var st = near.st;
    var fDeg = st.water_temp_f != null ? Math.round(st.water_temp_f) : Math.round(st.water_temp_c * 9 / 5 + 32);
    var srcOrg = st.source === "coops" ? "NOAA CO-OPS" : "NOAA NDBC";
    var stName = String(st.name || "").replace(/\s*\(.*\)$/, "");
    return {
      cls: "",
      text: "<b>Water temp:</b> " + esc(fDeg) + "°F (" + esc(st.water_temp_c.toFixed(1)) + "°C) at " + esc(stName) + " (" + esc(Math.max(1, Math.round(near.km))) + " km)",
      src: srcOrg + " · as of " + ptStamp(st.observed_utc)
    };
  }

  // ---- 5. Wind, NWS advisory, and computed wind-against-tide ----
  function nearestLiveWind(lat, lon) {
    var obs = window.SalishLiveObs;
    if (!obs || !obs.stations || !isLive()) return null;
    var best = null;
    Object.keys(obs.stations).forEach(function (id) {
      var s = obs.stations[id];
      if (!s || s.status !== "ok" || s.wind_kt == null || s.lat == null || !s.observed_utc) return;
      if (Date.now() - Date.parse(s.observed_utc) > 6 * HOUR) return;
      var d = km(lat, lon, s.lat, s.lon);
      if (d <= 25 && (!best || d < best.km)) best = { id: id, km: d, st: s };
    });
    return best;
  }
  function windAndChopRows(ctx, viewMs, curInfo, wx) {
    var rows = [];
    var liveW = !ctx.fresh ? nearestLiveWind(ctx.lat, ctx.lon) : null;
    var wxHour = null;
    if (wx && Array.isArray(wx.hours) && wx.hours.length) {
      wxHour = wx.hours.filter(function (h) { return Math.abs(h.t - viewMs) <= 90 * 60000; })
        .sort(function (a, b) { return Math.abs(a.t - viewMs) - Math.abs(b.t - viewMs); })[0] || null;
    }

    var windKt = null, windGust = null, windDir = null, windSrcShort = "";
    if (liveW) {
      var s = liveW.st;
      windKt = Math.round(s.wind_kt);
      windGust = s.gust_kt != null ? Math.round(s.gust_kt) : null;
      windDir = s.wind_dir_deg;
      windSrcShort = "NOAA NDBC " + liveW.id + " (as of " + ptStamp(s.observed_utc) + ")";
      rows.push({
        cls: windKt >= 18 ? "warn" : "",
        text: "<b>Wind now:</b> " + esc(compass(windDir)) + (windDir != null ? " " : "") + esc(windKt) + " kt" + (windGust != null && windGust > windKt ? " (gusts " + esc(windGust) + " kt)" : "") + " at " + esc(s.name),
        src: "NOAA NDBC " + liveW.id + " · as of " + ptStamp(s.observed_utc)
      });
    } else if (wxHour && wxHour.kt != null) {
      windKt = wxHour.kt;
      windGust = wxHour.gust;
      windDir = wxHour.dir;
      var asOf = wx.updated ? "as of " + ptStamp(wx.updated) : "for " + ptClock(wxHour.t) + " PT";
      windSrcShort = "NWS " + (wx.office || "") + " (" + asOf + ")";
      rows.push({
        cls: windKt >= 18 ? "warn" : "",
        text: "<b>Wind" + (isLive() ? "" : " (forecast)") + ":</b> " + esc(compass(windDir)) + (windDir != null ? " " : "") + esc(windKt) + " kt" + (windGust != null && windGust > windKt ? " (gusts " + esc(windGust) + " kt)" : ""),
        src: "NWS " + (wx.office || "forecast") + " hourly · " + asOf
      });
    }

    // Active NWS advisories / warnings
    if (wx && Array.isArray(wx.alerts) && wx.alerts.length) {
      var activeAl = wx.alerts.filter(function (a) {
        var ends = a.ends || a.expires;
        if (ends && Date.parse(ends) < viewMs) return false;
        if (!isLive()) {
          var onset = a.onset || a.effective;
          if (onset && Date.parse(onset) > viewMs + 12 * HOUR) return false;
        }
        return true;
      });
      if (activeAl.length) {
        var top = activeAl[0];
        var isWarn = /Warning/i.test(top.event || "");
        var until = top.ends || top.expires;
        var extra = activeAl.length > 1 ? " (+" + (activeAl.length - 1) + " more)" : "";
        rows.push({
          cls: isWarn ? "alert" : "warn",
          text: "<b>Advisory:</b> " + esc(top.event) + esc(extra) + (until ? " until " + esc(ptStamp(until)) : ""),
          src: (top.senderName || "NWS") + (top.sent ? " · as of " + ptStamp(top.sent) : "")
        });
      }
    }

    // Wind against tide (computed, saltwater only, requires BOTH wind dir and NOAA current)
    if (!ctx.fresh && curInfo && curInfo.cur && curInfo.curMatch && windKt != null && windDir != null) {
      var c = curInfo.cur, stName = curInfo.curMatch.st.spot;
      var chopText = null, chopCls = "";
      if (c.phase === "slack" || c.dir == null || (c.kt != null && c.kt < 0.3)) {
        chopText = "<b>Wind vs tide:</b> current near slack" + (c.kt != null ? " (" + c.kt.toFixed(1) + " kt)" : "") + " — little tide chop";
      } else if (angDiff(windDir, c.dir) <= 60) {
        chopCls = windKt >= 8 ? "warn" : "";
        chopText = "<b>Wind against tide:</b> " + esc(compass(windDir)) + " " + esc(windKt) + " kt opposing " +
          esc(c.kt != null ? c.kt.toFixed(1) + " kt " : "") + esc(c.phase) +
          (windKt >= 8 ? " — steeper, shorter chop" : " — light wind, minor chop");
      } else if (angDiff((windDir + 180) % 360, c.dir) <= 60) {
        chopText = "<b>Wind with tide:</b> " + esc(compass(windDir)) + " " + esc(windKt) + " kt moving with the " + esc(c.phase) + " — flatter chop";
      } else {
        chopText = "<b>Cross wind:</b> " + esc(compass(windDir)) + " " + esc(windKt) + " kt across the " + esc(c.phase) + " (not directly opposing)";
      }
      if (chopText) {
        rows.push({
          cls: chopCls,
          text: chopText,
          src: "Computed · NOAA " + stName + " + " + windSrcShort
        });
      }
    }
    return rows;
  }

  // ---- 6. Validated WA creel factors (ONLY when validated === true with effect_size) ----
  function evalValidatedFactors(doc, ctx) {
    if (!doc || (doc.status !== "validated" && doc.status !== "ok") || !Array.isArray(doc.factors)) return [];
    var areaKind = ctx && ctx.fresh ? (ctx.kind || "freshwater") : "saltwater";
    var out = [];
    doc.factors.forEach(function (f) {
      if (!f || f.validated !== true) return;
      if (typeof f.label !== "string" || !f.label.trim()) return;
      if (typeof f.effect_size !== "string" || !f.effect_size.trim()) return;
      if (Array.isArray(f.applies_to) && f.applies_to.length && f.applies_to.indexOf(areaKind) < 0 && f.applies_to.indexOf("all") < 0) return;
      var src = (f.source && String(f.source).trim()) || doc.source_doc || "WA creel analysis";
      out.push({
        cls: "fact",
        text: "<b>WA creel data:</b> " + esc(f.label.trim()) + " (" + esc(f.effect_size.trim()) + ")",
        src: src
      });
    });
    return out;
  }

  // ---- Render inside card ----
  function mountStrip(el) {
    var body = el.querySelector(".body");
    if (!body) return null;
    var existing = body.querySelector(".wt-strip");
    if (existing) return existing;
    var sec = document.createElement("section");
    sec.className = "wt-strip";
    sec.setAttribute("aria-label", "Why today");
    // Place right after urgent status banners (CLOSED/caution or hole live status) or card subtitle.
    var after = body.querySelector(":scope > .ld-status") ||
      body.querySelector(":scope > .hs-live") ||
      body.querySelector(":scope > .sub") ||
      body.querySelector(":scope > .big");
    if (after && after.parentNode === body) body.insertBefore(sec, after.nextSibling);
    else body.insertBefore(sec, body.firstChild);
    return sec;
  }

  function paint(sec, rows, viewMs) {
    if (!rows.length) { sec.hidden = true; return; }
    sec.hidden = false;
    var p = ptParts(viewMs);
    var dayBadge = (isLive() ? "Today · " : "Viewing · ") + MONTH_SHORT[p.m - 1] + " " + p.d;
    sec.innerHTML =
      '<div class="wt-head"><h4 class="wt-title">Why today?</h4><span class="wt-day">' + esc(dayBadge) + "</span></div>" +
      '<ul class="wt-list">' + rows.map(function (r) {
        return '<li class="wt-item' + (r.cls ? " " + esc(r.cls) : "") + '">' +
          '<span class="wt-dot" aria-hidden="true"></span>' +
          '<div class="wt-copy"><span class="wt-text">' + r.text + "</span>" +
          '<span class="wt-src">' + esc(r.src) + "</span></div></li>";
      }).join("") + "</ul>";
  }

  function renderForCard(el, lat, lon) {
    if (!el || el.hidden || !isFinite(lat) || !isFinite(lon)) return;
    var seq = ++renderSeq;
    activeCard = { el: el, lat: lat, lon: lon, seq: seq };
    var viewMs = NOW();
    var ctx = detectCard(el, lat, lon);
    var sec = mountStrip(el);
    if (!sec) return;

    // Synchronous pass with all locally loaded data (zero flicker)
    var fishRows = fishPresentRows(ctx, viewMs);
    var tideInfo = tideAndSlackRows(ctx, viewMs);
    var light = lightRow(lat, lon, viewMs);
    var temp = waterTempRow(ctx, viewMs);
    var baseRows = [].concat(fishRows, tideInfo.rows, light ? [light] : [], temp ? [temp] : []);
    var liveOnlyWind = windAndChopRows(ctx, viewMs, tideInfo, null);
    var creelRows = evalValidatedFactors(validatedDoc, ctx);
    paint(sec, baseRows.concat(liveOnlyWind, creelRows), viewMs);

    // Async enrichment with NWS hourly wind + active alerts (reuses weather.js cache)
    var W = window.SalishWeather;
    if (W && W.hours) {
      W.hours(lat, lon).then(function (wx) {
        if (seq !== renderSeq || !sec.isConnected || el.hidden) return;
        var wxRows = windAndChopRows(ctx, viewMs, tideInfo, wx);
        paint(sec, baseRows.concat(wxRows, creelRows), viewMs);
      }).catch(function () { /* fail closed: keep locally verified facts only */ });
    }
  }

  function rerenderActive() {
    if (!activeCard || !activeCard.el || activeCard.el.hidden || !activeCard.el.isConnected) return;
    renderForCard(activeCard.el, activeCard.lat, activeCard.lon);
  }

  // ---- Wire events & static data ----
  window.addEventListener("salish:card", function (e) {
    var d = e.detail || {};
    if (!d.el || !isFinite(+d.lat) || !isFinite(+d.lon)) return;
    renderForCard(d.el, +d.lat, +d.lon);
  });
  if (window.SalishTime) window.SalishTime.onChange(rerenderActive);
  window.addEventListener("salish:predictions", rerenderActive);
  window.addEventListener("salish:conditions", rerenderActive);
  window.addEventListener("salish:liveobs", rerenderActive);
  document.addEventListener("salishruns:ready", rerenderActive);

  if (window.SalishWaters && window.SalishWaters.ready) window.SalishWaters.ready.then(rerenderActive).catch(function () {});
  if (window.SalishStocking && window.SalishStocking.ready) window.SalishStocking.ready.then(rerenderActive).catch(function () {});

  fetch("./data/marine_areas.geojson", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d && Array.isArray(d.features)) { marineAreas = d; rerenderActive(); } })
    .catch(function () {});

  fetch("./data/good_day_factors.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { if (d && typeof d === "object") { validatedDoc = d; rerenderActive(); } })
    .catch(function () {});

  window.SalishWhyToday = {
    sunTimes: sunTimes,
    findLongStand: findLongStand,
    evalValidatedFactors: evalValidatedFactors,
    rerender: rerenderActive
  };
})();
