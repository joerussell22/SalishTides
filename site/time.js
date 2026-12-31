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
  // Date-only plans never select a forecast instant. Pacific calendar days
  // can disagree even when the two UTC timestamps share a day.
  function planningDay() {
    var plan = window.SalishPlan && window.SalishPlan.get && window.SalishPlan.get();
    return plan && /^20\d\d-\d\d-\d\d$/.test(plan.date) ? plan.date : "";
  }
  function differentTripDay() {
    var day = planningDay(), view = day && pt(now());
    return !!(view && day !== [view.y, ("0" + view.m).slice(-2), ("0" + view.d).slice(-2)].join("-"));
  }
  function set(date, restored) {
    var ms = date == null ? null : parse(date);
    if (ms != null && !Number.isFinite(ms)) return;
    if (!restored && ms != null && Math.abs(ms - Date.now()) < 60000) ms = null;
    // Today, Live mode and Back to now also reset all mounted sliders.
    // reset() clears the offset before re-entering set(null).
    if (ms == null && scrubState && scrubState.offsetHours) { reset(); return; }
    if (ms === fixed) return;
    fixed = ms;
    document.documentElement.classList.toggle("tm-away", fixed != null);
    var t = now(), live = fixed == null;
    fns.slice().forEach(function (fn) { try { fn(t, live); } catch (e) { if (window.console) console.warn(e); } });
    var detail = { ms:t, live:live };
    if (restored) detail.restored = true;
    try { window.dispatchEvent(new CustomEvent("salish:time", { detail:detail })); } catch (e) { /* old browser */ }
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
    pt: pt, fromPT: fromPT, clock: clock, planningDay: planningDay, differentTripDay: differentTripDay,
    parse: parse, isValid: isValid, parseInterval: parseInterval,
    MIN_MS: MIN_MS, MAX_MS: MAX_MS
  };

  // SalishTimeScrubber: 36-hour scrubber over VALID NOAA predictions only.
  // Live observed feeds (NDBC wind/buoy, NWS alerts, USGS river gauge) are
  // ALWAYS marked as current observation only — never extrapolated forward.
  var SCRUB_MIN = 0;
  var SCRUB_MAX = 36;
  var SCRUB_DEFAULT_STEP = 0.5;
  var OBS_NOTICE = "Live observations (NDBC wind/buoy, NWS alerts, USGS river gauge): current observation only \u2014 not extrapolated.";
  var scrubState = {
    offsetHours: 0,
    baseMs: null,
    targetMs: Date.now(),
    step: SCRUB_DEFAULT_STEP,
    hasValidPredictions: false
  };
  var mountedScrubbers = [];
  var scrubCssAdded = false;

  function clampOffset(hours, step) {
    var s = (step === 1 || step === 0.5) ? step : SCRUB_DEFAULT_STEP;
    var n = Number(hours);
    if (!Number.isFinite(n)) return 0;
    var clamped = Math.max(SCRUB_MIN, Math.min(SCRUB_MAX, n));
    return Math.round(clamped / s) * s;
  }

  function detectValidPredictionBounds(predOpt) {
    var pred = predOpt || (typeof window !== "undefined" ? window.SalishPredictions : null);
    if (!pred || pred.__fromCache || typeof pred !== "object") return null;
    var minT = Infinity, maxT = -Infinity;
    function scan(map) {
      if (!map || typeof map !== "object") return;
      Object.keys(map).forEach(function (id) {
        var st = map[id];
        if (!st || st.status !== "ok") return;
        var arr = Array.isArray(st.series) ? st.series : (Array.isArray(st.events) ? st.events : null);
        if (!arr || !arr.length) return;
        for (var i = 0; i < arr.length; i++) {
          var row = arr[i];
          var raw = Array.isArray(row) ? row[0] : (row && (row.time_utc || row.t));
          var t = parse(raw);
          if (Number.isFinite(t)) {
            if (t < minT) minT = t;
            if (t > maxT) maxT = t;
          }
        }
      });
    }
    scan(pred.tides);
    scan(pred.currents);
    if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT < minT) return null;
    return { minMs: minT, maxMs: maxT };
  }

  function formatScrubLabel(targetMs, offsetHours) {
    if (offsetHours === 0) return "Now";
    var p = pt(targetMs);
    var nowP = pt(Date.now());
    var day = "";
    if (p && nowP && (p.y !== nowP.y || p.m !== nowP.m || p.d !== nowP.d)) {
      var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      day = days[p.wd] + " ";
    }
    var off = offsetHours % 1 === 0 ? "+" + offsetHours + "h" : "+" + offsetHours.toFixed(1) + "h";
    return day + clock(targetMs) + " (" + off + ")";
  }

  function isObservationExtrapolated() {
    return false;
  }

  function getScrubState(predOpt) {
    var bounds = detectValidPredictionBounds(predOpt);
    var isNow = scrubState.offsetHours === 0;
    var base = isNow ? Date.now() : (scrubState.baseMs != null ? scrubState.baseMs : Date.now());
    var targetMs = isNow ? base : base + scrubState.offsetHours * HOUR;
    var withinPred = !!(bounds && targetMs >= bounds.minMs && targetMs <= bounds.maxMs);
    scrubState.hasValidPredictions = !!bounds;
    return {
      offsetHours: scrubState.offsetHours,
      targetMs: targetMs,
      isNow: isNow,
      baseMs: base,
      minHours: SCRUB_MIN,
      maxHours: SCRUB_MAX,
      step: scrubState.step,
      hasValidPredictions: !!bounds,
      withinPredictionWindow: withinPred,
      observationExtrapolated: false,
      observationNotice: OBS_NOTICE
    };
  }

  function ensureScrubCSS() {
    if (scrubCssAdded || typeof document === "undefined" || !document.head || !document.createElement) return;
    scrubCssAdded = true;
    var s = document.createElement("style");
    s.id = "salish-time-scrubber-css";
    s.textContent = [
      ".st-time-notice{position:fixed;top:var(--below-wx,100px);left:50%;transform:translateX(-50%);z-index:7;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 24px);width:max-content;box-sizing:border-box;padding:4px 6px 4px 14px;border:1px solid var(--st-border-interactive);border-radius:12px;background:var(--st-board-elevated);color:var(--st-ink-chalk);font:600 14px/1.4 var(--st-font-sans)}",
      ".st-time-notice button{min-width:44px;min-height:44px;border:0;background:none;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}",
      ".st-scrubber{display:grid;gap:6px;padding:10px 12px;border-radius:var(--st-radius-card,12px);border:1px solid var(--st-divider-passive,var(--st-chalk-line,rgba(27,43,39,.14)));background:var(--st-board-elevated,#F8F3E6);color:var(--st-ink-chalk,var(--st-chalk-primary,#1B2B27));font-family:var(--st-font-sans,Inter,system-ui,sans-serif)}",
      ".st-scrubber-top{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".st-scrubber-label{font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--st-ink-chalk,var(--st-chalk-primary,#1B2B27))}",
      ".st-scrubber-label.away{color:var(--st-accent-brass-ink,var(--st-signal-active,#8A6A12))}",
      ".st-scrubber-now{min-height:44px;min-width:60px;padding:0 14px;border-radius:9999px;border:1px solid var(--st-border-interactive,var(--st-chalk-guide,rgba(27,43,39,.3)));background:transparent;color:var(--st-ink-chalk,var(--st-chalk-primary,#1B2B27));font:600 13px/1 var(--st-font-sans,Inter,system-ui,sans-serif);cursor:pointer}",
      ".st-scrubber-now[aria-pressed=\"true\"]{background:var(--st-cta-bg,#12362F);border-color:var(--st-cta-bg,#12362F);color:var(--st-cta-ink,#F8F3E6)}",
      ".st-scrubber-range{width:100%;min-height:44px;margin:0;accent-color:var(--st-accent-brass,#C9A441);cursor:pointer}",
      ".st-scrubber-now:focus-visible,.st-scrubber-range:focus-visible{outline:2px solid var(--st-focus-ring,var(--st-accent-brass,#C9A441));outline-offset:2px}",
      ".st-scrubber-ticks{display:flex;justify-content:space-between;font-size:12px;color:var(--st-ink-muted,var(--st-chalk-muted,#4E5F5A));font-variant-numeric:tabular-nums}",
      ".st-scrubber-meta{margin:0;font-size:12px;line-height:1.35;color:var(--st-ink-muted,var(--st-chalk-muted,#4E5F5A))}",
      ".st-scrubber-obs{margin:0;font-size:12px;line-height:1.35;color:var(--st-amber-ink,var(--st-signal-warn,#92400E))}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function updateMountedUI(st) {
    mountedScrubbers.forEach(function (m) {
      if (!m || !m.root) return;
      if (m.input) m.input.value = String(st.offsetHours);
      if (m.label) {
        m.label.textContent = formatScrubLabel(st.targetMs, st.offsetHours);
        if (m.label.classList && m.label.classList.toggle) m.label.classList.toggle("away", !st.isNow);
      }
      if (m.nowBtn) {
        m.nowBtn.setAttribute("aria-pressed", String(st.isNow));
        m.nowBtn.disabled = false;
      }
      if (m.predNote) {
        m.predNote.textContent = !st.hasValidPredictions
          ? "No valid NOAA predictions loaded \u2014 showing time offset only."
          : st.withinPredictionWindow
            ? "NOAA predictions only (next 36 hours)."
            : "Selected time is outside loaded NOAA predictions.";
      }
      if (m.obsNote) {
        m.obsNote.textContent = OBS_NOTICE;
        m.obsNote.hidden = st.isNow;
      }
    });
  }

  var timeNotice;
  function setOffset(hours, opts) {
    if (timeNotice) { timeNotice.remove(); timeNotice = null; }
    var step = (opts && (opts.step === 1 || opts.step === 0.5)) ? opts.step : scrubState.step;
    var next = clampOffset(hours, step);
    var isNow = next === 0;
    var base = isNow ? Date.now() : (opts && Number.isFinite(opts.baseMs) ? opts.baseMs : (scrubState.baseMs != null ? scrubState.baseMs : Date.now()));
    var targetMs = isNow ? base : base + next * HOUR;

    scrubState.step = step;
    scrubState.offsetHours = next;
    scrubState.baseMs = isNow ? null : base;
    scrubState.targetMs = targetMs;

    set(isNow ? null : targetMs, !!(opts && opts.restored));
    var st = getScrubState(opts && opts.predictions);
    updateMountedUI(st);
    try {
      window.dispatchEvent(new CustomEvent("salish:timechange", {
        detail: {
          offsetHours: st.offsetHours,
          targetMs: st.targetMs,
          isNow: st.isNow
        }
      }));
    } catch (e) { /* old browser */ }
    return st;
  }

  function reset(opts) {
    return setOffset(0, opts);
  }

  // Re-open an exact public forecast instant without rounding it to the
  // current half hour or extrapolating any station measurements.
  function restore(targetMs) {
    var delta = targetMs - Date.now();
    if (!Number.isSafeInteger(targetMs) || !inBounds(targetMs) || delta <= 0 || delta > SCRUB_MAX * HOUR) {
      reset({restored:true});
      var message = delta <= 0 ? "Saved forecast time has passed. Showing now." :
        "Saved time is outside the 36-hour forecast window. Showing now.";
      if (typeof document !== "undefined" && document.body && document.createElement) {
        ensureScrubCSS();
        timeNotice = document.createElement("div");
        timeNotice.className = "st-time-notice";
        timeNotice.setAttribute("role","status");
        timeNotice.textContent = message;
        var button = document.createElement("button");
        button.type = "button";
        button.textContent = "Dismiss";
        button.addEventListener("click", function () { timeNotice.remove(); timeNotice = null; });
        timeNotice.appendChild(button);
        document.body.appendChild(timeNotice);
      }
      return {notice:message};
    }
    var offset = Math.ceil(2 * delta / HOUR) / 2;
    return setOffset(offset, {step:0.5, baseMs:targetMs - offset * HOUR, restored:true});
  }

  function mount(container, opts) {
    if (!container || typeof document === "undefined" || !document.createElement) return null;
    ensureScrubCSS();
    var step = (opts && (opts.step === 1 || opts.step === 0.5)) ? opts.step : SCRUB_DEFAULT_STEP;
    scrubState.step = step;
    var st = getScrubState(opts && opts.predictions);
    var wrap = document.createElement("div");
    wrap.className = "st-scrubber";
    wrap.setAttribute("data-salish-scrubber", "1");
    wrap.innerHTML =
      '<div class="st-scrubber-top">' +
        '<span class="st-scrubber-label' + (st.isNow ? "" : " away") + '" data-scrub-label aria-live="polite">' +
          formatScrubLabel(st.targetMs, st.offsetHours) +
        "</span>" +
        '<button type="button" class="st-scrubber-now" data-scrub-now aria-pressed="' + String(st.isNow) + '">Now</button>' +
      "</div>" +
      '<input type="range" class="st-scrubber-range" data-scrub-range min="0" max="36" step="' + String(step) + '" value="' + String(st.offsetHours) + '" aria-label="Scrub NOAA predictions over the next 36 hours">' +
      '<div class="st-scrubber-ticks" aria-hidden="true"><span>Now</span><span>+12h</span><span>+24h</span><span>+36h</span></div>' +
      '<p class="st-scrubber-meta" data-scrub-pred></p>' +
      '<p class="st-scrubber-obs" data-scrub-obs' + (st.isNow ? " hidden" : "") + ">" + OBS_NOTICE + "</p>";
    container.innerHTML = "";
    container.appendChild(wrap);

    var input = wrap.querySelector("[data-scrub-range]");
    var nowBtn = wrap.querySelector("[data-scrub-now]");
    var label = wrap.querySelector("[data-scrub-label]");
    var predNote = wrap.querySelector("[data-scrub-pred]");
    var obsNote = wrap.querySelector("[data-scrub-obs]");
    var entry = { root: wrap, input: input, nowBtn: nowBtn, label: label, predNote: predNote, obsNote: obsNote };
    mountedScrubbers.push(entry);
    updateMountedUI(st);

    function onInput() {
      setOffset(Number(input.value), { step: step, predictions: opts && opts.predictions });
    }
    function onNow() {
      reset({ step: step, predictions: opts && opts.predictions });
    }
    if (input && input.addEventListener) input.addEventListener("input", onInput);
    if (nowBtn && nowBtn.addEventListener) nowBtn.addEventListener("click", onNow);

    return {
      el: wrap,
      setOffset: function (h) { return setOffset(h, { step: step, predictions: opts && opts.predictions }); },
      reset: function () { return reset({ step: step, predictions: opts && opts.predictions }); },
      getState: function () { return getScrubState(opts && opts.predictions); },
      isObservationExtrapolated: isObservationExtrapolated,
      destroy: function () {
        if (input && input.removeEventListener) input.removeEventListener("input", onInput);
        if (nowBtn && nowBtn.removeEventListener) nowBtn.removeEventListener("click", onNow);
        mountedScrubbers = mountedScrubbers.filter(function (x) { return x !== entry; });
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      }
    };
  }

  if (typeof window !== "undefined" && window.addEventListener) {
    ["salish:predictions", "salish:predictions-failed", "online", "offline"].forEach(function (ev) {
      window.addEventListener(ev, function () { updateMountedUI(getScrubState()); });
    });
  }

  window.SalishTimeScrubber = {
    mount: mount,
    restore: restore,
    history: function (at, forecast) {
      // Older history lacks a forecast flag. Recover the exact instant when
      // representable. Never clamp a separate calendar selection to 36 hours.
      var delta = at - Date.now();
      if (forecast || (delta > 0 && delta <= SCRUB_MAX * HOUR)) return restore(at);
      if (scrubState.offsetHours) {
        scrubState.offsetHours = 0;
        scrubState.baseMs = null;
        scrubState.targetMs = null;
        updateMountedUI(getScrubState());
      }
      set(at);
    },
    setOffset: setOffset,
    reset: reset,
    getState: getScrubState,
    isObservationExtrapolated: isObservationExtrapolated
  };
})();
