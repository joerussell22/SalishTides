// On-device NOAA CO-OPS tidal harmonic prediction engine (Schureman 1958).
// Computes tide height (ft MLLW), 30-min series, and high/low extrema from
// bundled NOAA CO-OPS harmonic constituents (site/harmonics-data.js) so tides
// render immediately without "Loading" and keep working offline.
// API: window.SalishHarmonics.{heightAt, extrema, series, station, nearest, stations}
(function (g) {
  "use strict";
  var DEG = Math.PI / 180;
  var RAD = 180 / Math.PI;
  var HOUR = 3600000;
  var J2000 = Date.UTC(2000, 0, 1, 12, 0, 0);

  // [tau, s, h, p, ps, constDeg, nodalKey] for the 37 standard NOAA constituents.
  var SPEC = {
    M2: [2, 0, 0, 0, 0, 0, "M2"], S2: [2, 2, -2, 0, 0, 0, "1"],
    N2: [2, -1, 0, 1, 0, 0, "M2"], K1: [1, 1, 0, 0, 0, -90, "K1"],
    M4: [4, 0, 0, 0, 0, 0, "M4"], O1: [1, -1, 0, 0, 0, 90, "O1"],
    M6: [6, 0, 0, 0, 0, 0, "M6"], MK3: [3, 1, 0, 0, 0, -90, "MK3"],
    S4: [4, 4, -4, 0, 0, 0, "1"], MN4: [4, -1, 0, 1, 0, 0, "M4"],
    NU2: [2, -1, 2, -1, 0, 0, "M2"], S6: [6, 6, -6, 0, 0, 0, "1"],
    MU2: [2, -2, 2, 0, 0, 0, "M2"], "2N2": [2, -2, 0, 2, 0, 0, "M2"],
    OO1: [1, 3, 0, 0, 0, -90, "OO1"], LAM2: [2, 1, -2, 1, 0, 180, "M2"],
    S1: [1, 1, -1, 0, 0, 0, "1"], M1: [1, 0, 0, 0, 0, -90, "M1"],
    J1: [1, 2, 0, -1, 0, -90, "J1"], MM: [0, 1, 0, -1, 0, 0, "MM"],
    SSA: [0, 0, 2, 0, 0, 0, "1"], SA: [0, 0, 1, 0, 0, 0, "1"],
    MSF: [0, 2, -2, 0, 0, 0, "MSF"], MF: [0, 2, 0, 0, 0, 0, "MF"],
    RHO: [1, -2, 2, -1, 0, 90, "O1"], Q1: [1, -2, 0, 1, 0, 90, "O1"],
    T2: [2, 2, -3, 0, 1, 0, "1"], R2: [2, 2, -1, 0, -1, 180, "1"],
    "2Q1": [1, -3, 0, 2, 0, 90, "O1"], P1: [1, 1, -2, 0, 0, 90, "1"],
    "2SM2": [2, 4, -4, 0, 0, 0, "M2"], M3: [3, 0, 0, 0, 0, 0, "M3"],
    L2: [2, 1, 0, -1, 0, 180, "L2"], "2MK3": [3, -1, 0, 0, 0, 90, "2MK3"],
    K2: [2, 2, 0, 0, 0, 0, "K2"], M8: [8, 0, 0, 0, 0, 0, "M8"],
    MS4: [4, 2, -2, 0, 0, 0, "M2"]
  };

  function astro(ms) {
    var T = (ms - J2000) / (86400000 * 36525);
    var s = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T;
    var h = 280.4664567 + 36000.76982779 * T + 0.0003032 * T * T;
    var p = 83.3532465 + 4069.0137287 * T - 0.0103200 * T * T;
    var N = 125.0445479 - 1934.1362891 * T + 0.0020754 * T * T;
    var ps = 282.9373409 + 1.71945766667 * T + 0.00045688889 * T * T;
    var ut = (((ms % 86400000) + 86400000) % 86400000) / HOUR;
    return { tau: 15 * ut + h - s + 180, s: s, h: h, p: p, N: N, ps: ps };
  }

  function nodal(a) {
    var N = ((a.N % 360) + 540) % 360 - 180;
    var Nr = N * DEG;
    var I = Math.acos(0.9136949 - 0.03569256 * Math.cos(Nr));
    var sH = Math.sin(Nr / 2), cH = Math.cos(Nr / 2);
    var A = Math.atan2(1.01883 * sH, cH), B = Math.atan2(0.64412 * sH, cH);
    var nu = (A - B) * RAD;
    var xi = N - (A + B) * RAD;
    var sI = Math.sin(I), s2I = Math.sin(2 * I), cI2 = Math.cos(I / 2), sI2 = Math.sin(I / 2);
    var nuP = Math.atan2(s2I * Math.sin(nu * DEG), s2I * Math.cos(nu * DEG) + 0.3347) * RAD;
    var nu2P = Math.atan2(sI * sI * Math.sin(2 * nu * DEG), sI * sI * Math.cos(2 * nu * DEG) + 0.0727) * RAD;
    var Pr = (a.p - xi) * DEG;
    var tI2 = Math.tan(I / 2);
    var Ra = Math.sqrt(Math.max(1e-6, 1 - 12 * tI2 * tI2 * Math.cos(2 * Pr) + 36 * Math.pow(tI2, 4)));
    var R = Math.atan2(Math.sin(2 * Pr), (1 / (6 * tI2 * tI2)) - Math.cos(2 * Pr)) * RAD;
    var Qa = Math.sqrt(Math.max(1e-6, 2.310 + 1.435 * Math.cos(2 * Pr)));
    var Q = Math.atan2(0.483 * Math.sin(Pr), Math.cos(Pr)) * RAD;
    var fM2 = Math.pow(cI2, 4) / 0.9154, uM2 = 2 * xi - 2 * nu;
    var fO1 = (sI * cI2 * cI2) / 0.3800, uO1 = 2 * xi - nu;
    var fK1 = Math.sqrt(0.8965 * s2I * s2I + 0.6001 * s2I * Math.cos(nu * DEG) + 0.1006), uK1 = -nuP;
    var fK2 = Math.sqrt(19.0444 * Math.pow(sI, 4) + 2.7702 * sI * sI * Math.cos(2 * nu * DEG) + 0.0981);
    return {
      "1": [1, 0], M2: [fM2, uM2], M4: [fM2 * fM2, 2 * uM2], M6: [Math.pow(fM2, 3), 3 * uM2],
      M8: [Math.pow(fM2, 4), 4 * uM2], M3: [Math.pow(fM2, 1.5), 1.5 * uM2],
      O1: [fO1, uO1], K1: [fK1, uK1], K2: [fK2, -nu2P],
      J1: [s2I / 0.7214, -nu], OO1: [(sI * sI2 * sI2) / 0.0164, -2 * xi - nu],
      MF: [(sI * sI) / 0.1578, -2 * xi], MM: [(2 / 3 - sI * sI) / 0.5021, 0],
      L2: [fM2 * Ra, uM2 - R], M1: [fO1 * Qa, xi - nu + Q],
      MK3: [fM2 * fK1, uM2 + uK1], "2MK3": [fM2 * fM2 * fK1, 2 * uM2 - uK1],
      MSF: [fM2, -uM2]
    };
  }

  function data() { return g.SalishHarmonicsData || null; }
  function rawStation(id) { var d = data(); return d && d.stations ? d.stations[id] || null : null; }

  // LOAD-BEARING: NOAA CO-OPS prediction tables evaluate Schureman nodal factors (f, u)
  // once per calendar year at mid-year (July 1 12:00 UTC). Do NOT switch this to Jan 1
  // (degrades up to ~67 min / 0.31 ft) or per-date (~15 min / 0.20 ft); locked by test_harmonics.mjs.
  var nodalCache = {};
  function nodalFor(ms) {
    var yr = new Date(ms).getUTCFullYear();
    if (!nodalCache[yr]) nodalCache[yr] = nodal(astro(Date.UTC(yr, 6, 1, 12, 0, 0)));
    return nodalCache[yr];
  }

  function heightAt(id, ms) {
    var st = rawStation(id);
    if (!st) return null;
    var a = astro(ms), nd = nodalFor(ms), sum = st.z0_mllw_ft;
    for (var i = 0; i < st.constituents.length; i++) {
      var c = st.constituents[i], sp = SPEC[c[0]];
      if (!sp) continue;
      var fu = nd[sp[6]] || [1, 0];
      var V = sp[0] * a.tau + sp[1] * a.s + sp[2] * a.h + sp[3] * a.p + sp[4] * a.ps + sp[5];
      sum += fu[0] * c[1] * Math.cos((V + fu[1] - c[2]) * DEG);
    }
    return sum;
  }

  // Refine a bracketed extremum [a, b] with golden-section search to ~5 s precision.
  function refine(id, a, b, isHigh) {
    var phi = 0.61803398875, c = b - phi * (b - a), d = a + phi * (b - a);
    var fc = heightAt(id, c), fd = heightAt(id, d);
    for (var i = 0; i < 16; i++) {
      if (isHigh ? fc > fd : fc < fd) {
        b = d; d = c; fd = fc; c = b - phi * (b - a); fc = heightAt(id, c);
      } else {
        a = c; c = d; fc = fd; d = a + phi * (b - a); fd = heightAt(id, d);
      }
    }
    var tm = Math.round(((a + b) / 2) / 60000) * 60000;
    return { time_utc: new Date(tm).toISOString(), type: isHigh ? "high" : "low", height_ft_mllw: +heightAt(id, tm).toFixed(2) };
  }

  // A turn of 0.1 ft or less is the water standing on a slope, not a high or low.
  function dropStands(list) {
    var out = [], ok = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i], p = out[out.length - 1];
      if (p && Math.abs(e.height_ft_mllw - p.height_ft_mllw) <= 0.1) continue;
      out.push(e);
    }
    for (var j = 0; j < out.length; j++) {
      var a = ok[ok.length - 1];
      if (a && a.type === out[j].type) {
        if (out[j].type === "high" ? out[j].height_ft_mllw > a.height_ft_mllw : out[j].height_ft_mllw < a.height_ft_mllw) ok[ok.length - 1] = out[j];
        continue;
      }
      ok.push(out[j]);
    }
    return ok;
  }

  function extrema(id, fromMs, toMs) {
    if (!rawStation(id)) return [];
    var step = 15 * 60000, out = [];
    var t0 = Math.floor(fromMs / step) * step - step;
    var prevT = t0, prevH = heightAt(id, prevT);
    var curT = t0 + step, curH = heightAt(id, curT);
    for (var nxtT = curT + step; nxtT <= toMs + step; nxtT += step) {
      var nxtH = heightAt(id, nxtT);
      var isHigh = curH >= prevH && curH > nxtH;
      var isLow = curH <= prevH && curH < nxtH;
      if (isHigh || isLow) {
        var ev = refine(id, prevT, nxtT, isHigh);
        var et = Date.parse(ev.time_utc);
        if (et >= fromMs && et <= toMs) out.push(ev);
      }
      prevT = curT; prevH = curH; curT = nxtT; curH = nxtH;
    }
    return dropStands(out);
  }

  function series(id, fromMs, toMs, stepMin) {
    if (!rawStation(id)) return [];
    var step = (stepMin || 30) * 60000, out = [];
    var t0 = Math.floor(fromMs / step) * step;
    for (var t = t0; t <= toMs + step; t += step) {
      out.push([new Date(t).toISOString(), +heightAt(id, t).toFixed(2)]);
    }
    return out;
  }

  // Build a NOAA-compatible tide station object centered around nowMs (±1 day series,
  // -1..+8 day events for swings/tags).
  function station(id, nowMs) {
    var st = rawStation(id);
    if (!st) return null;
    var now = nowMs != null ? nowMs : Date.now();
    return {
      id: id, name: st.name, lat: st.lat, lon: st.lon,
      status: "ok", datum: "MLLW", source: "harmonics",
      events: extrema(id, now - 24 * HOUR, now + 8 * 24 * HOUR),
      series_ft: series(id, now - 4 * HOUR, now + 26 * HOUR, 30),
      source_url: st.harcon_url
    };
  }

  function nearest(lat, lon, maxNm) {
    var d = data(), best = null, lim = maxNm != null ? maxNm : Infinity;
    if (!d || !d.stations || !isFinite(lat) || !isFinite(lon)) return null;
    Object.keys(d.stations).forEach(function (id) {
      var st = d.stations[id];
      var dy = (st.lat - lat) * 60, dx = (st.lon - lon) * 60 * Math.cos(lat * DEG);
      var nm = Math.hypot(dx, dy);
      if (nm <= lim && (!best || nm < best.nm)) best = { id: id, nm: nm, st: st };
    });
    return best;
  }

  function stations() { var d = data(); return d && d.stations ? Object.keys(d.stations) : []; }

  g.SalishHarmonics = {
    heightAt: heightAt, extrema: extrema, series: series,
    station: station, nearest: nearest, stations: stations
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
