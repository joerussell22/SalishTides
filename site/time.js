// SalishTides time machine: one shared "now" for the whole app.
// Every layer that shows something time-dependent (current arrows, slack box,
// tide row, charts, run chips, stocking "days ago", weather day) reads
// SalishTime.now() instead of Date.now(), so picking another day/hour in the
// sheet's scrubber moves everything together. Default is real time ("live").
//
//   SalishTime.now()        ms since epoch: the viewed moment (or real time when live)
//   SalishTime.set(date)    view a Date / ms; null (or within a minute of real time) = live
//   SalishTime.live()       true when following real time
//   SalishTime.onChange(fn) fn(ms, live) after every set(); also fires window "salish:time"
//   SalishTime.pt(ms)       Pacific wall clock {y, m, d, h, mi, wd}
//   SalishTime.fromPT(y, m, d, h, mi)  UTC ms of a Pacific wall-clock time (DST-safe)
//   SalishTime.clock(ms)    one display format everywhere: "2:42 PM"
(function () {
  "use strict";
  var fixed = null, fns = [];
  var HOUR = 3600000;
  var MIN_MS = Date.UTC(2000, 0, 1, 0, 0, 0);
  var MAX_MS = Date.UTC(2100, 0, 1, 0, 0, 0) - 1;
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;
  var DUR_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", weekday: "short",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });

  function validYMD(y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    var chk = new Date(Date.UTC(y, m - 1, d));
    return chk.getUTCFullYear() === y && chk.getUTCMonth() === m - 1 && chk.getUTCDate() === d;
  }
  function inBounds(ms, bounds) {
    if (!Number.isFinite(ms) || ms < MIN_MS || ms > MAX_MS) return false;
    if (!bounds) return true;
    if (bounds.invalid) return false;
    if (Number.isFinite(bounds.min) && ms < bounds.min) return false;
    if (Number.isFinite(bounds.max) && (bounds.exclusiveMax ? ms >= bounds.max : ms > bounds.max)) return false;
    return true;
  }
  function parse(v, bounds) {
    var ms = NaN;
    if (typeof v === "number") {
      ms = v;
    } else if (v instanceof Date || Object.prototype.toString.call(v) === "[object Date]") {
      ms = v.getTime();
    } else if (typeof v === "string") {
      var s = v.trim();
      var m = ISO_RE.exec(s);
      if (!m) return NaN;
      var y = +m[1], mo = +m[2], d = +m[3];
      if (!validYMD(y, mo, d)) return NaN;
      if (m[4] != null) {
        var hh = +m[4], mi = +m[5], ss = m[6] != null ? +m[6] : 0;
        if (hh > 23 || mi > 59 || ss > 59) return NaN;
        if (m[8] && m[8] !== "Z" && m[8] !== "z") {
          var off = m[8].slice(1).replace(":", "");
          var oh = +off.slice(0, 2), om = +off.slice(2, 4);
          if (oh > 23 || om > 59) return NaN;
        }
      }
      ms = Date.parse(s);
    } else {
      return NaN;
    }
    return inBounds(ms, bounds) ? ms : NaN;
  }
  function isValid(v, bounds) { return Number.isFinite(parse(v, bounds)); }
  function parseDurationMs(durStr) {
    if (typeof durStr !== "string") return NaN;
    var s = durStr.trim();
    if (!s || s === "P" || s === "PT") return NaN;
    var m = DUR_RE.exec(s);
    if (!m || (m[1] == null && m[2] == null && m[3] == null && m[4] == null)) return NaN;
    var ms = (((+(m[1] || 0) * 24 + +(m[2] || 0)) * 60 + +(m[3] || 0)) * 60 + +(m[4] || 0)) * 1000;
    return Number.isFinite(ms) && ms > 0 ? ms : NaN;
  }
  function parseInterval(str) {
    if (typeof str !== "string") return null;
    var s = str.trim();
    var slash = s.indexOf("/");
    if (slash < 0 || s.indexOf("/", slash + 1) >= 0) return null;
    var start = parse(s.slice(0, slash));
    var durMs = parseDurationMs(s.slice(slash + 1));
    if (!Number.isFinite(start) || !Number.isFinite(durMs)) return null;
    var end = start + durMs;
    if (!Number.isFinite(end) || end > MAX_MS + 1) return null;
    return { min: start, max: end, exclusiveMax: true };
  }

  function pt(ms) {
    var t = parse(ms);
    if (!Number.isFinite(t)) return null;
    var o = {};
    FMT.formatToParts(new Date(t)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: WD[o.weekday] };
  }
  function fromPT(y, m, d, h, mi) {
    var hh = h == null ? 0 : h, mn = mi == null ? 0 : mi;
    if (!validYMD(y, m, d) || !Number.isInteger(hh) || hh < 0 || hh > 23 || !Number.isInteger(mn) || mn < 0 || mn > 59) return NaN;
    var guess = Date.UTC(y, m - 1, d, hh, mn), t = guess;
    for (var i = 0; i < 2; i++) { // offset = wall clock at t minus t; two passes settle DST edges
      var w = pt(t);
      if (!w) return NaN;
      var off = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - Math.floor(t / 60000) * 60000;
      t = guess - off;
    }
    return inBounds(t) ? t : NaN;
  }
  function now() { return fixed == null ? Date.now() : fixed; }
  function set(date) {
    var ms = date == null ? null : parse(date);
    if (ms != null && !Number.isFinite(ms)) return;
    if (ms != null && Math.abs(ms - Date.now()) < 60000) ms = null;
    if (ms === fixed) return;
    fixed = ms;
    document.documentElement.classList.toggle("tm-away", fixed != null);
    var t = now(), live = fixed == null;
    fns.slice().forEach(function (fn) { try { fn(t, live); } catch (e) { if (window.console) console.warn(e); } });
    try { window.dispatchEvent(new CustomEvent("salish:time", { detail: { ms: t, live: live } })); } catch (e) { /* old browser */ }
  }
  function onChange(fn) { fns.push(fn); return fn; }
  function clock(ms) {
    var p = pt(ms);
    if (!p) return "unknown";
    var h = p.h % 12;
    if (!h) h = 12;
    return h + ":" + (p.mi < 10 ? "0" : "") + p.mi + " " + (p.h < 12 ? "AM" : "PM");
  }

  window.SalishTime = {
    now: now, set: set, onChange: onChange, live: function () { return fixed == null; },
    pt: pt, fromPT: fromPT, clock: clock,
    parse: parse, isValid: isValid, parseInterval: parseInterval,
    MIN_MS: MIN_MS, MAX_MS: MAX_MS
  };
})();
