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
//
// One "today", too. A panel that names a month, counts "N days ago" or says which
// records the day may show asks these, so it follows the scrubber like the rest:
//   SalishTime.day()        Pacific calendar day {y, m, d} of the viewed moment
//   SalishTime.realDay()    the same on the real clock
//   SalishTime.today(ms)    that day as "YYYY-MM-DD", to compare with a record's date
//   SalishTime.dayNum(iso)  a "YYYY-MM-DD" date as a day count, to sort and subtract
//   SalishTime.daysAgo(iso, ms)  whole days from that date to that day (0 for a later date)
//   SalishTime.onOrBefore(list, ms)  the {date: "YYYY-MM-DD"} records not after that day
// With no ms argument these read the viewed moment; pass Date.now() to ask about real time.
// A record (a fish plant, a catch sample) is a dated event: a viewed day shows none after it.
(function () {
  "use strict";
  var fixed = null, fns = [];
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", weekday: "short",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });

  function pt(ms) {
    var o = {};
    FMT.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: WD[o.weekday] };
  }
  function fromPT(y, m, d, h, mi) {
    var guess = Date.UTC(y, m - 1, d, h || 0, mi || 0), t = guess;
    for (var i = 0; i < 2; i++) { // offset = wall clock at t minus t; two passes settle DST edges
      var w = pt(t), off = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) - Math.floor(t / 60000) * 60000;
      t = guess - off;
    }
    return t;
  }
  function now() { return fixed == null ? Date.now() : fixed; }
  function set(date) {
    var ms = date == null ? null : +date;
    if (ms != null && !isFinite(ms)) return;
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
    if (typeof ms === "string") ms = Date.parse(ms);
    var p = pt(+ms), h = p.h % 12;
    if (!h) h = 12;
    return h + ":" + (p.mi < 10 ? "0" : "") + p.mi + " " + (p.h < 12 ? "AM" : "PM");
  }

  function day(ms) {
    var p = pt(ms == null ? now() : +ms);
    return { y: p.y, m: p.m, d: p.d };
  }
  function realDay() { return day(Date.now()); }
  function iso(p) { return p.y + "-" + (p.m < 10 ? "0" : "") + p.m + "-" + (p.d < 10 ? "0" : "") + p.d; }
  function today(ms) { return iso(day(ms)); }
  function dayNum(date) { var p = String(date).split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function daysAgo(date, ms) { return Math.max(0, Math.round(dayNum(today(ms)) - dayNum(date))); }
  function onOrBefore(list, ms) {
    var t = dayNum(today(ms));
    return list.filter(function (r) { return dayNum(r.date) <= t; });
  }

  window.SalishTime = { now: now, set: set, onChange: onChange, live: function () { return fixed == null; }, pt: pt, fromPT: fromPT, clock: clock,
    day: day, realDay: realDay, today: today, dayNum: dayNum, daysAgo: daysAgo, onOrBefore: onOrBefore };
})();
