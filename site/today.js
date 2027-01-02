// SalishTides home: "Typical [Month] runs & patterns" (was "What's hot today", AO-035) + the date/time scrubber.
//
// Top of the bottom sheet:
//  - a slim scrubber: 14 day chips (today ... +13 days) and an hour slider
//    whose track is shaded by daylight. It drives window.SalishTime (time.js),
//    so the whole app (current arrows, slack box, tide row and charts, run
//    chips, stocking "days ago", weather day) follows the viewed moment.
//    When not live, a "Viewing Sat Dec 27, 6:00 AM · Back to now" pill shows.
//  - one line of conditions for the viewed day: daylight, moon, NWS wind and
//    any advisory (from weather.js, when that day is inside the forecast).
//  - 3-5 tappable "hot" cards built only from data the app already loads.
//    No scores: each card states its facts in plain words.
//
// Ranking rule (in order; ties keep the order listed):
//  0. WDFW creel samples, if reports.js is loaded: the two best fish-per-angler
//     species (min 5 anglers sampled) in the last 14, else 30, else 60 days.
//  1. Runs at peak (runs.json strength 3), then 2. runs "running" (strength 2),
//     one card per species (its strongest run). Within a strength, runs with a
//     daylight slack that day at one of our current stations in the run's
//     marine areas come first, earliest slack first.
//  2b. (between 1 and 2) WDFW hatchery trap returns in the last 7 days
//     (conditions.js, counts.json), at most 2, one per species, only counts > 0.
//  3. The most recently stocked lake in the last 7 days (stocking.json; ties:
//     more fish).
//  4. Runs with only "a few" fish (strength 1).
//  5. If that leaves fewer than 3 cards: the next daylight slack windows.
// Species picks (species.js chip row, 'salish:species'): when any fish are
// picked, run and catch-report cards for other fish are left out (and the
// trout-lake card, which no chip covers); daylight slacks stay. The Layers
// toggle "Show what's running now" off ('salish:innow') drops run cards for
// fish that aren't picked. Tapping a card points the guides and depth glow at
// its fish (SalishSpecies.focus, no filtering) and flies the map to its spot /
// opens its card.
(function () {
  "use strict";
  var T = window.SalishTime;
  if (!T) return;
  var HOUR = 3600000, DAY = 86400000, DAYS = 14, MAX = 5;
  var SEA = { lat: 47.6, lon: -122.4 }; // daylight for central Puget Sound
  // Marine areas of our current stations (WDFW Marine Area map). Possession
  // Sound Entrance sits on the 8-2 / 9 line, so it is not tied to a run.
  var STATION_AREA = { PUG1606: "9", PCT1496: "9", PUG1509: "10", PUG1515: "10" };
  var STRENGTH = { 3: "peak run", 2: "running", 1: "a few around" };
  var MOONS = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clock(ms) { return T.clock ? T.clock(ms) : new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }); }
  function longWhen(ms) { return new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }) + ", " + clock(ms); }
  function hourName(h) { var p = T.pt(T.now()); return clock(T.fromPT(p.y, p.m, p.d, h, 0)); }
  function dayStart(ms) { var p = T.pt(ms); return T.fromPT(p.y, p.m, p.d, 0, 0); }
  function addDays(ms, n) { var p = T.pt(ms + n * DAY + 12 * HOUR); return T.fromPT(p.y, p.m, p.d, 0, 0); } // DST-safe day steps

  // ---- sunrise / sunset ----
  // NOAA Global Monitoring Laboratory, "General Solar Position Calculations"
  // (gml.noaa.gov/grad/solcalc/solareqns.PDF): fractional year γ, equation of
  // time and declination series, hour angle at zenith 90.833° (refraction +
  // solar disc), sunrise/sunset UTC minutes = 720 − 4(lon ± ha) − eqtime.
  function sun(ms, lat, lon) {
    var S = window.SalishSlack;
    if (S && typeof S.sun === "function") {
      var times = S.sun(ms, lat, lon);
      if (times) return times;
    }
    var p = T.pt(ms), y = p.y, doy = Math.round((Date.UTC(y, p.m - 1, p.d) - Date.UTC(y, 0, 1)) / DAY) + 1;
    var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    var g = 2 * Math.PI / (leap ? 366 : 365) * (doy - 1);
    var eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    var dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    var r = Math.PI / 180, phi = lat * r;
    var ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(phi) * Math.cos(dec)) - Math.tan(phi) * Math.tan(dec)) / r;
    var base = Date.UTC(y, p.m - 1, p.d);
    return { rise: base + (720 - 4 * (lon + ha) - eq) * 60000, set: base + (720 - 4 * (lon - ha) - eq) * 60000 };
  }
  // ---- moon (mean synodic month, same rule as the sheet's Moon row) ----
  function moon(ms) {
    var syn = 29.530588853, age = (((ms - Date.UTC(2000, 0, 6, 18, 14)) / DAY) % syn + syn) % syn;
    return { name: MOONS[Math.floor(age / syn * 8 + 0.5) % 8], big: age < 2.5 || age > syn - 2.5 || Math.abs(age - syn / 2) < 2.5 };
  }

  // ---- styles ----
  var css = [
    ".tm{margin:0 0 10px}",
    ".tm-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px}",
    ".tm-top h2{margin:0;font-size:16px;letter-spacing:-.01em}",
    ".tm-top h2 small{font-weight:600;color:var(--muted);font-size:14px;margin-left:6px}",
    ".hot-runs-btn{flex:none;display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:0 4px;border:0;background:none;color:var(--st-signal-active,var(--teal));font:650 14px/1 Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap}",
    ".hot-runs-btn:hover{text-decoration:underline}.hot-runs-btn:focus-visible{outline:2px solid var(--st-signal-active,var(--teal));outline-offset:2px;border-radius:6px}",
    ".tm-away .hot-runs-btn{display:none}",
    ".tm-pill{display:none;align-items:center;gap:0;max-width:100%;border-radius:999px;background:linear-gradient(180deg,#F2C46B,#E0A84F);color:#0F141A;font:700 14px/1 Inter,system-ui,sans-serif;box-shadow:0 4px 14px rgba(224,168,79,.25)}",
    ".tm-pill span{min-width:0;padding:4px 4px 4px 12px;line-height:18px;text-wrap:balance}",
    ".tm-pill button{flex:none;min-height:44px;padding:0 12px;border:0;border-left:1px solid rgba(15,20,26,.25);background:transparent;color:#0F141A;font:800 14px/1 Inter,system-ui,sans-serif;cursor:pointer;border-radius:0 999px 999px 0}",
    ".tm-pill button:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    ".tm-away .tm-pill{display:inline-flex}.tm-away .tm-top h2{display:none}",
    ".tm-days{display:flex;gap:4px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:none;margin:8px -16px 0;padding:0 16px 2px}",
    ".tm-days::-webkit-scrollbar{display:none}",
    ".tm-day{flex:0 0 auto;scroll-snap-align:start;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:46px;height:48px;border-radius:14px;border:1px solid transparent;background:rgba(255,255,255,.04);color:var(--muted);cursor:pointer;font:600 12px/1 Inter,system-ui,sans-serif}",
    ".tm-day b{font-size:16px;color:var(--text);font-weight:700;font-variant-numeric:tabular-nums}",
    ".tm-day[aria-pressed=true]{background:var(--teal);color:#0F141A;border-color:var(--teal)}.tm-day[aria-pressed=true] b{color:#0F141A}",
    ".tm-day:focus-visible{outline:2px solid var(--teal);outline-offset:1px}",
    ".tm-hour{display:flex;align-items:center;gap:10px;margin-top:8px}",
    ".tm-hour input{flex:1;-webkit-appearance:none;appearance:none;height:28px;background:transparent;margin:0;cursor:pointer}",
    ".tm-hour input::-webkit-slider-runnable-track{height:8px;border-radius:4px;background:var(--trk)}",
    ".tm-hour input::-moz-range-track{height:8px;border-radius:4px;background:var(--trk)}",
    ".tm-hour input::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;margin-top:-7px;border-radius:50%;background:#fff;border:3px solid var(--teal);box-shadow:0 2px 6px rgba(0,0,0,.4)}",
    ".tm-hour input::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid var(--teal)}",
    ".tm-hour input:focus-visible{outline:2px solid var(--teal);outline-offset:2px;border-radius:6px}",
    ".tm-hour output{flex:0 0 52px;text-align:right;font:700 14px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}",
    ".hot{margin:0 0 12px}",
    ".hot-cond{display:flex;flex-wrap:wrap;gap:4px 12px;margin:0 0 8px;font-size:14px;color:var(--muted);background:none;border:0;padding:0;text-align:left;cursor:pointer;font-family:inherit}",
    ".hot-cond span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}",
    ".hot-cond svg{width:14px;height:14px;flex:none}",
    ".hot-cond .adv{padding:3px 8px;border-radius:999px;font-weight:700;color:#0F141A;background:#F2C46B}.hot-cond .adv.red{background:#F26A5E}",
    ".hot-cards{display:flex;gap:8px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin:0 -16px;padding:2px 16px 4px}",
    ".hot-cards::-webkit-scrollbar{display:none}",
    ".hot-card{position:relative;flex:0 0 min(78%,250px);scroll-snap-align:start;display:flex;flex-direction:column;gap:4px;min-height:92px;padding:11px 12px 11px 15px;border-radius:16px;border:1px solid rgba(255,255,255,.08);",
    "  background:linear-gradient(135deg,color-mix(in srgb,var(--c) 18%,transparent),rgba(255,255,255,.03) 70%);color:var(--text);text-align:left;cursor:pointer;font-family:inherit;overflow:hidden}",
    ".hot-card::before{content:'';position:absolute;left:0;top:10px;bottom:10px;width:4px;border-radius:0 3px 3px 0;background:var(--c)}",
    ".hot-card:hover{border-color:rgba(255,255,255,.18)}",
    ".hot-main{width:100%;display:flex;flex-direction:column;gap:4px;padding:0;border:0;background:none;color:inherit;text-align:left;cursor:pointer;font-family:inherit}",
    ".hot-main:focus-visible{outline:2px solid var(--st-signal-active,var(--teal));outline-offset:2px;border-radius:4px}",
    ".hot-card .k{display:flex;align-items:center;gap:6px;font:800 12px/1 Inter,system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--c)}",
    ".hot-card .k em{font-style:normal;color:var(--muted);letter-spacing:.06em}",
    ".hot-card .k .hot-go{margin-left:auto;color:var(--st-chalk-muted,var(--muted));font-size:12px;letter-spacing:0}",
    ".hot-card b{font-size:16px;line-height:1.2;letter-spacing:-.01em}",
    ".hot-card small{font-size:14px;line-height:1.35;color:var(--muted)}",
    ".hot-card small strong{color:var(--text);font-weight:650}",
    ".hot-foot{display:flex;align-items:center;gap:8px;margin-top:4px}",
    ".hot-src-link{display:inline-flex;align-items:center;min-height:24px;font-size:12px;font-weight:600;color:var(--st-signal-active,var(--teal));text-decoration:none}",
    ".hot-src-link:hover{text-decoration:underline}.hot-src-link:focus-visible{outline:2px solid var(--st-signal-active,var(--teal));outline-offset:2px;border-radius:4px}",
    ".hot-empty{font-size:14px;color:var(--muted);margin:0}",
    ".hot-empty-btn{margin-top:8px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--st-chalk-line,rgba(241,245,249,.12));background:var(--st-board-pill,#162030);color:var(--st-signal-active,var(--teal));font:650 14px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    ".hot-src{margin:6px 0 0;font-size:12px;color:var(--muted)}",
    ".sheet .rows-h{margin:0 0 6px;font-size:14px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}",
    ".tm-away .sheet{box-shadow:0 -2px 0 #E0A84F inset,0 -6px 24px rgba(224,168,79,.12)}",
    "@media (min-width:900px){.tm-away .sheet{box-shadow:0 0 0 1px #E0A84F}}",
    ".mk.none{background:#3A4652;opacity:.75}",
    ".approx{margin:4px 0 0;font-size:12px;color:var(--muted)}",
    ".tm-away .mk.wind{opacity:.35}",
    ".tm-cardbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px;padding:8px 8px 8px 12px;border-radius:12px;background:rgba(224,168,79,.14);border:1px solid rgba(224,168,79,.4);font-size:14px;font-weight:600}",
    ".tm-cardbar button{min-height:44px;padding:0 12px;border-radius:999px;border:0;background:#E0A84F;color:#0F141A;font:800 12px/1 Inter,system-ui,sans-serif;cursor:pointer}",
    "@media (prefers-reduced-motion:reduce){.hot-cards,.tm-days{scroll-behavior:auto}}"
  ].join("\n");
  var st = document.createElement("style");
  st.id = "today-css";
  st.textContent = css;
  document.head.appendChild(st);

  // ---- build ----
  var sheet = document.getElementById("sheet");
  if (!sheet) return;
  var oldH = sheet.querySelector("h2");
  var box = document.createElement("div");
  box.innerHTML =
    '<div class="tm" role="group" aria-label="Pick a day and hour">' +
      '<div class="tm-top"><h2 id="hotTitle"></h2>' +
      '<button type="button" class="hot-runs-btn" id="hotRunsBtn">Run calendar ▸</button>' +
      '<div class="tm-pill" role="status"><span id="tmWhen"></span><button type="button" id="tmLive">Back to now</button></div></div>' +
      '<div class="tm-days" id="tmDays"></div>' +
      '<div class="tm-hour"><input type="range" id="tmHour" min="0" max="23" step="1" aria-label="Hour of day"><output id="tmHourOut" for="tmHour"></output></div>' +
    "</div>" +
    '<section class="hot" aria-labelledby="hotTitle"><button type="button" class="hot-cond" id="hotCond" aria-label="Conditions; show forecast"></button>' +
      '<div class="hot-cards" id="hotCards"></div><p class="hot-src" id="hotNote" hidden></p>' +
      "</section>";
  var grip = sheet.querySelector(".grip");
  while (box.firstChild) sheet.insertBefore(box.firstChild, oldH || (grip ? grip.nextSibling : sheet.firstChild));
  if (oldH) { oldH.classList.add("rows-h"); oldH.textContent = "Right now"; }

  var daysEl = document.getElementById("tmDays"), hourEl = document.getElementById("tmHour"), hourOut = document.getElementById("tmHourOut");
  var cardsEl = document.getElementById("hotCards"), condEl = document.getElementById("hotCond");

  function viewDayIndex() {
    var t0 = dayStart(Date.now()), v = dayStart(T.now());
    for (var i = 0; i < DAYS; i++) if (addDays(t0, i) === v) return i;
    return -1;
  }
  function paintDays() {
    var t0 = dayStart(Date.now()), sel = viewDayIndex(), h = "";
    for (var i = 0; i < DAYS; i++) {
      var d = addDays(t0, i), p = T.pt(d + 12 * HOUR);
      var wd = new Date(d + 12 * HOUR).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" });
      var full = new Date(d + 12 * HOUR).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric" });
      h += '<button type="button" class="tm-day" data-i="' + i + '" aria-pressed="' + (i === sel) + '" aria-label="' + esc(full) + '">' + (i === 0 ? "Today" : esc(wd)) + "<b>" + p.d + "</b></button>";
    }
    daysEl.innerHTML = h;
    var on = daysEl.querySelector('[aria-pressed="true"]');
    if (on) { var l = on.offsetLeft - 16; if (l < daysEl.scrollLeft || l + on.offsetWidth > daysEl.scrollLeft + daysEl.clientWidth) daysEl.scrollLeft = Math.max(0, l - 40); }
  }
  function paintHour() {
    var v = T.now(), p = T.pt(v), ds = dayStart(v), today = viewDayIndex() === 0;
    var nowH = T.pt(Date.now()).h;
    hourEl.min = today ? String(nowH) : "0";
    hourEl.value = String(p.h);
    hourOut.textContent = hourName(p.h);
    hourEl.setAttribute("aria-valuetext", hourName(p.h));
    // Track: night / daylight shading for the viewed day.
    var s = sun(ds + 12 * HOUR, SEA.lat, SEA.lon), lo = +hourEl.min, span = 23 - lo || 1;
    var a = Math.max(0, Math.min(100, ((s.rise - ds) / HOUR - lo) / span * 100)), b = Math.max(0, Math.min(100, ((s.set - ds) / HOUR - lo) / span * 100));
    hourEl.style.setProperty("--trk", "linear-gradient(90deg,#1E2833 0%,#1E2833 " + a.toFixed(1) + "%,#5FB3A3 " + (a + 3).toFixed(1) + "%,#9FD3C7 " + ((a + b) / 2).toFixed(1) + "%,#5FB3A3 " + (b - 3).toFixed(1) + "%,#1E2833 " + b.toFixed(1) + "%,#1E2833 100%)");
    document.getElementById("tmWhen").textContent = "Viewing " + longWhen(v);
  }
  function go(dayIdx, hour) {
    var p = T.pt(addDays(dayStart(Date.now()), dayIdx) + 12 * HOUR), real = T.pt(Date.now());
    if (dayIdx === 0 && hour <= real.h) { T.set(null); return; }
    T.set(T.fromPT(p.y, p.m, p.d, hour, 0));
  }
  daysEl.addEventListener("click", function (e) {
    var b = e.target.closest(".tm-day");
    if (!b) return;
    // From live, a new day opens at 7 AM (around first light); after that the hour sticks.
    var i = +b.dataset.i, h = T.live() ? 7 : T.pt(T.now()).h;
    if (i === 0) { T.set(null); return; }
    go(i, h);
  });
  hourEl.addEventListener("input", function () {
    var i = viewDayIndex();
    if (i < 0) i = 0;
    go(i, +hourEl.value);
  });
  function backToNow() {
    if (window.SalishModes && window.SalishModes.setView) window.SalishModes.setView("live");
    else T.set(null);
  }
  document.getElementById("tmLive").addEventListener("click", backToNow);
  var hotRunsBtn = document.getElementById("hotRunsBtn");
  function modeState() {
    var s = (window.SalishModes && window.SalishModes.get && window.SalishModes.get()) ||
      (window.SalishIntent && window.SalishIntent.read && window.SalishIntent.read().plan) || null;
    return {
      activity: (s && s.activity) || "all",
      water: (s && s.water) || "",
      access: (s && s.access) || ""
    };
  }
  function activity() { return modeState().activity; }
  function openCalendar() {
    var ms = modeState(), mode = ms.activity;
    if (mode === "clam" || mode === "crab") return;
    var target = (mode === "rivers" || ms.water === "fresh") ? window.SalishWaters : window.SalishRuns;
    if (target && target.open) target.open();
  }
  if (hotRunsBtn) hotRunsBtn.addEventListener("click", openCalendar);

  // ---- hot list ----
  function stations() {
    var P = window.SalishPredictions;
    return P ? Object.keys(P.currents || {}).filter(function (id) { return P.currents[id] && P.currents[id].status === "ok" && Array.isArray(P.currents[id].events); }).map(function (id) { return { id: id, st: P.currents[id] }; }) : [];
  }
  function fishingWindow(e) {
    var S = window.SalishSlack;
    return S && typeof S.fishingWindow === "function" ? S.fishingWindow(e) : null;
  }
  // Keep a daylight prediction on the list until its fishing window ends.
  function slacks(view) {
    var ds = dayStart(view), de = addDays(ds, 1), out = {};
    stations().forEach(function (x) {
      if (!Number.isFinite(x.st.lat) || !Number.isFinite(x.st.lon)) return;
      var s = sun(ds + 12 * HOUR, x.st.lat, x.st.lon);
      x.st.events.forEach(function (e) {
        if (!e || e.type !== "slack" || typeof e.time_utc !== "string") return;
        var t = Date.parse(e.time_utc);
        if (!(t >= ds && t < de && t >= s.rise && t <= s.set)) return;
        var w = fishingWindow(e);
        if ((w ? w[1] : t) < view || (out[x.id] && out[x.id].t <= t)) return;
        var a = Date.parse(e.win_start_utc), b = Date.parse(e.win_end_utc);
        out[x.id] = { id: x.id, spot: x.st.spot, t: t, label: e.label, win: w, weak: a <= t && t <= b ? [a, b] : null };
      });
    });
    return out;
  }
  function parseMarineUnits(units) {
    var areas = [], byArea = {};
    (units || []).forEach(function (u) {
      var m = String(u).match(/^ma:([\d-]+)(?:\/([a-z0-9-]+))?$/);
      if (!m) return;
      var a = m[1], isSub = !!m[2];
      if (!byArea[a]) { areas.push(a); byArea[a] = { subs: [], whole: false }; }
      if (isSub) byArea[a].subs.push(String(u));
      else byArea[a].whole = true;
    });
    return { areas: areas, byArea: byArea };
  }
  function bestSlackFor(units, sl) {
    var areas = parseMarineUnits(units).areas;
    return Object.keys(sl).filter(function (id) { return areas.indexOf(STATION_AREA[id]) >= 0; }).map(function (id) { return sl[id]; })
      .sort(function (a, b) { return a.t - b.t; })[0] || null;
  }
  // In freshwater mode, use the inland calendar's Pacific date and parity.
  // Avoid suggesting a fishery on a reach with an access or closure caveat.
  function inlandRuns() {
    var W = window.SalishWaters, out = [];
    if (!W || !W.waters || !W.inNow || !W.caveatBanner) return out;
    W.waters().forEach(function (w) {
      var caution = W.caveatBanner(w);
      if (caution && (caution.closed || caution.demoteDirections)) return;
      var run = W.inNow(w.id).find(function (r) { return picked(r.species); });
      if (!run) return;
      var full = (w.runs || []).find(function (r) { return r.id === run.id; });
      if (!full) return;
      out.push({ kind: "run", run: run, strength: run.strength, waterId: w.id,
        units: [], where: [w.name], months: full.months, sources: full.sources });
    });
    return out.sort(function (a, b) { return b.strength - a.strength; });
  }
  function runCards(view, sl, ms) {
    var mode = ms.activity, water = ms.water;
    if (mode === "rivers" || water === "fresh") return inlandRuns();
    if (mode === "clam" || mode === "crab") return [];
    var R = window.SalishRuns;
    if (!R || !R.activeNow) return [];
    var all = {}; (R.runs() || []).forEach(function (r) { all[r.id] = r; });
    var seen = {}, out = [];
    R.activeNow(new Date(view)).forEach(function (r) { // already strongest first
      var full = all[r.id] || {}, units = full.units || [];
      if (water === "salt" || mode === "shore" || mode === "boat") {
        units = units.filter(function (u) { return /^ma:/.test(u); });
        if (!units.length) return;
      }
      if (seen[r.species]) return;
      seen[r.species] = 1;
      var slack = bestSlackFor(units, sl);
      out.push({ kind: "run", strength: r.strength, slack: slack, run: r, units: units, where: full.where || [], months: full.months || [], sources: full.sources || [] });
    });
    out.sort(function (a, b) { return b.strength - a.strength || (a.slack ? 0 : 1) - (b.slack ? 0 : 1) || (a.slack && b.slack ? a.slack.t - b.slack.t : 0); });
    return out;
  }
  // Anglers think in "Area # · Name" (WDFW Marine Areas, data/units/units.json).
  // A run across most of the Sound just says so; the Strait/San Juans get added.
  // The names are WDFW's own, letter for letter: for Areas 5 to 13 the name on the WDFW page that data/marine_areas.csv
  // cites (the same spelling the rules and the search show). scripts/check_mirrors.py fails the build if they drift from
  // that table (they had: "Deception Pass and Skagit Bay" had lost Hope Island).
  var AREA_NAMES = { "1": "Ilwaco", "2": "Westport-Ocean Shores", "2-1": "Willapa Bay", "2-2": "Grays Harbor", "3": "La Push", "4": "Neah Bay",
    "5": "Sekiu and Pillar Point", "6": "East Juan de Fuca Strait", "7": "San Juan Islands", "8-1": "Deception Pass, Hope Island, and Skagit Bay",
    "8-2": "Ports Susan and Gardner", "9": "Admiralty Inlet", "10": "Seattle-Bremerton Area", "11": "Tacoma-Vashon Island", "12": "Hood Canal", "13": "South Puget Sound" };
  var SUB_AREA_NAMES = {
    "ma:8-2/tulalip-terminal": "Tulalip Terminal Area",
    "ma:10/shilshole-bay": "Shilshole Bay",
    "ma:10/west-elliott-bay": "West Elliott Bay",
    "ma:10/east-elliott-bay": "East Elliott Bay",
    "ma:10/harbor-island-duwamish": "Harbor Island / Duwamish Waterway",
    "ma:10/sinclair-inlet": "Sinclair Inlet / Port Orchard",
    "ma:10/agate-pass": "Agate Pass",
    "ma:12/north-ayock": "Hood Canal North of Ayock Point",
    "ma:12/south-ayock": "Hood Canal South of Ayock Point",
    "ma:12/tarboo-bay": "Tarboo Bay",
    "ma:12/hoodsport-hatchery-zone": "Hoodsport Hatchery Zone",
    "ma:12/skokomish-mouth": "Skokomish River Mouth / Annas Bay"
  };
  var SOUND = ["8-1", "8-2", "9", "10", "11", "12", "13"], STRAIT = ["4", "5", "6", "7"];
  function unitFallbackName(u) {
    var s = String(u || "").replace(/^[a-z]+:/, "").replace(/[#\/]/g, " ");
    return s.split("-").map(function (w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : ""; }).join(" ");
  }
  function areasText(units, where) {
    var parsed = parseMarineUnits(units), n = parsed.areas;
    if (!n.length) {
      if (where && where.length) return where[0];
      return units && units.length ? unitFallbackName(units[0]) : "";
    }
    var inSound = n.filter(function (a) { return SOUND.indexOf(a) >= 0; }).length, inStrait = n.filter(function (a) { return STRAIT.indexOf(a) >= 0; }).length;
    if (inSound >= 4) return inStrait ? "Puget Sound-wide + Strait" : "Puget Sound-wide";
    if (n.length >= 3) return "Areas " + n.join(", ");
    return n.map(function (a) {
      var info = parsed.byArea[a];
      var label = (!info.whole && info.subs.length === 1 && SUB_AREA_NAMES[info.subs[0]]) || AREA_NAMES[a];
      return "Area " + a + (label ? " · " + label : "");
    }).join(" / ");
  }
  // Run window from the run calendar months, e.g. "Oct–Apr" (wraps the new year).
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function monthsText(months) {
    var on = {}; (months || []).forEach(function (x) { if (x && x.m) on[x.m] = true; });
    var ms = Object.keys(on).map(Number).sort(function (a, b) { return a - b; });
    if (!ms.length || ms.length === 12) return ms.length ? "year-round" : "";
    var start = ms[0];
    for (var i = 0; i < ms.length; i++) { if (!on[((ms[i] + 10) % 12) + 1]) { start = ms[i]; break; } } // first month whose previous month is off
    var end = start; while (on[(end % 12) + 1] && ((end % 12) + 1) !== start) end = (end % 12) + 1;
    return MON[start - 1] + (end !== start ? "–" + MON[end - 1] : "");
  }
  function slackText(sl, withSpot) {
    var line = "Predicted slack <strong>" + esc(clock(sl.t)) + "</strong>" + (withSpot ? " at " + esc(sl.spot) : "");
    if (sl.win) line += "<br>Slack fishing window " + esc(clock(sl.win[0])) + "–" + esc(clock(sl.win[1]));
    if (sl.weak) line += "<br>Estimated weak current " + esc(clock(sl.weak[0])) + "–" + esc(clock(sl.weak[1]));
    return line;
  }

  // reports.js (optional): WDFW creel samples via SalishReports.hot(days) →
  // { top: [{ area, label, species, fish, anglers, per_angler, last_date }] },
  // sorted by fish per angler. Samples are thin in winter, so widen the window
  // 14 → 30 → 60 days until some area/species has fish from at least
  // MIN_ANGLERS sampled anglers (so one lucky boat doesn't top the list), and
  // say which window it is. Nothing qualifies: say so, rank nothing on it.
  var MIN_ANGLERS = 5, reportNote = "";
  function reportCards() {
    var Rp = window.SalishReports;
    reportNote = "";
    if (!Rp || typeof Rp.hot !== "function") return Promise.resolve([]);
    return Promise.resolve(Rp.ready).then(function () {
      var wins = [14, 30, 60];
      for (var i = 0; i < wins.length; i++) {
        var h = Rp.hot(wins[i]), top = h && Array.isArray(h.top) ? h.top : [], seen = {};
        var got = top.filter(function (r) {
          if (!r || r.per_angler == null || !(r.anglers >= MIN_ANGLERS) || !(r.fish > 0) || seen[r.species]) return false;
          seen[r.species] = 1; return true;
        }).slice(0, 2);
        if (got.length) return got.map(function (r) {
          return { kind: "report", species: String(r.species).toLowerCase(), per: +r.per_angler, area: r.area, label: r.label || "", anglers: r.anglers, fish: r.fish, date: r.last_date || (h && h.latest_date) || "", days: wins[i], url: (h && h.source_url) || "https://wdfw.wa.gov/fishing/reports/creel/puget" };
        });
      }
      reportNote = "No catch sampled recently (WDFW creel, last 60 days).";
      return [];
    }).catch(function () { return []; });
  }
  function niceISO(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : String(iso || "");
  }

  var COLORS = { chinook: "#F2B35B", coho: "#62C6EA", pink: "#F38DB5", chum: "#A3D97E", sockeye: "#F26A5E", steelhead: "#8FB4FF", trout: "#7CFFB2", slack: "#9FD3C7", report: "#F2C46B" };
  function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

  // Species picks and the in-now toggle (species.js); nothing picked = every fish.
  function picked(id) { var S = window.SalishSpecies; return !S || !S.isPicked || S.isPicked(String(id || "").toLowerCase()); }
  function anyPicks() { var S = window.SalishSpecies; return !!(S && S.selectedList && S.selectedList().length); }
  function showNow() { var S = window.SalishSpecies; return !S || !S.showNow || S.showNow(); }

  function emergencyHint(unitId, view) {
    var E = window.SalishEmergency;
    if (!E || typeof E.evaluate !== "function") return "";
    var dayInfo = typeof E.resolveTripDate === "function"
      ? E.resolveTripDate(null, { useContext: true, viewMs: view })
      : { ok: true, date: E.ptDate ? E.ptDate(view) : null };
    if (!dayInfo || !dayInfo.ok || !dayInfo.date) return " · Verify WDFW rules (trip day unverified)";
    if (!unitId) return "";
    var day = dayInfo.date;
    var res = E.evaluate({ unit_id: unitId }, E.getFeed ? E.getFeed() : null, { freshnessNow: Date.now(), targetDate: day });
    if (!res || res.status === "clear") return "";
    if (res.active && res.active.length) return " · WDFW rule active (" + day + " PT)";
    if (res.status === "unverified" || res.coverageWarning) return " · Verify WDFW rules (" + day + " PT)";
    return "";
  }

  var seqN = 0, items = [], paintedActivity = "";
  function compute() {
    var my = ++seqN, view = T.now(), ms = modeState(), mode = ms.activity, water = ms.water;
    var stateKey = mode + "|" + water + "|" + ms.access;
    var shell = mode === "clam" || mode === "crab", inland = water === "fresh" || mode === "rivers";
    var marine = !shell && !inland, allowInland = !shell && water !== "salt" && (mode === "all" || inland);
    var sl = marine || mode === "crab" ? slacks(view) : {};
    if (stateKey !== paintedActivity) {
      items = []; cardsEl.innerHTML = ""; reportNote = "";
      document.getElementById("hotNote").hidden = true;
      paintedActivity = stateKey;
    }
    document.getElementById("hotTitle").textContent = shell ? (mode === "clam" ? "Shellfish checks" : "Crab checks") : hotTitle(view);
    if (hotRunsBtn) {
      hotRunsBtn.hidden = shell;
      hotRunsBtn.textContent = inland ? "Rivers & lakes ▸" : "Run calendar ▸";
    }
    (marine ? reportCards() : Promise.resolve([])).then(function (reps) {
      if (my !== seqN) return;
      var picks = anyPicks(), now = showNow();
      reps = reps.filter(function (r) { return picked(r.species); });
      var runs = runCards(view, sl, ms).filter(function (r) { return picked(r.run.species) && (now || (picks && picked(r.run.species))); }), list = [];
      // Fresh catch reports (14-day window) lead; older ones go after the runs
      // so a weeks-old sample never outranks what is running today.
      var fresh = reps.filter(function (r) { return r.days <= 14; }), stale = reps.filter(function (r) { return r.days > 14; });
      fresh.forEach(function (r) { list.push(r); });
      runs.filter(function (r) { return r.strength >= 3; }).forEach(function (r) { list.push(r); });
      // WDFW hatchery trap returns in the last 7 days (conditions.js), after peak runs.
      var C = window.SalishConditions, hatch = allowInland && C && C.hatcheryHot ? C.hatcheryHot() : [];
      hatch.filter(function (h) { return picked(h.species); }).slice(0, 2).forEach(function (h) { list.push({ kind: "hatch", h: h }); });
      runs.filter(function (r) { return r.strength === 2; }).forEach(function (r) { list.push(r); });
      stale.forEach(function (r) { list.push(r); });
      var S = window.SalishStocking, lake = allowInland && S && S.recent ? S.recent(7).filter(function (w) { return w.lat != null; })[0] : null;
      if (lake && !picks) list.push({ kind: "lake", lake: lake });
      runs.filter(function (r) { return r.strength < 2; }).forEach(function (r) { list.push(r); });
      list = list.slice(0, MAX);
      if (list.length < 3) {
        Object.keys(sl).map(function (id) { return sl[id]; }).sort(function (a, b) { return a.t - b.t; })
          .filter(function (s) { return !list.some(function (c) { return c.slack && c.slack.id === s.id; }); })
          .slice(0, 3 - list.length).forEach(function (s) { list.push({ kind: "slack", slack: s }); });
      }
      items = list;
      paintCards(view);
      document.getElementById("hotNote").textContent = reportNote;
      document.getElementById("hotNote").hidden = !marine || !reportNote;
    });
    paintCond(view);
  }
  function safeURL(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function hostTag(src) {
    if (window.SalishRecon && window.SalishRecon.sourceTag) return window.SalishRecon.sourceTag(src);
    var u = String((src && src.url) || "").toLowerCase(), k = String((src && src.kind) || "").toLowerCase();
    if (/wdfw\.medium\.com/.test(u)) return "WDFW blog";
    if (/wdfw\.wa\.gov|data\.wa\.gov/.test(u)) return "WDFW";
    if (/noaa\.gov/.test(u)) return "NOAA";
    if (/nisqually-nsn\.gov|tulaliptribes|quinault|suquamish|skokomish|lummi|muckleshoo/.test(u)) return "Tribal";
    if (k === "forum") return "Forum";
    if (k === "guide") return "Guide";
    return "Article";
  }
  function cardSource(c) {
    if (!c) return null;
    if (c.kind === "report") return { label: "WDFW creel", url: safeURL(c.url) || "https://wdfw.wa.gov/fishing/reports/creel/puget" };
    if (c.kind === "hatch") return { label: "WDFW hatchery counts", url: safeURL(c.h && c.h.url) || "https://data.wa.gov/d/9q4e-xhag" };
    if (c.kind === "lake") return { label: "WDFW fish plants", url: safeURL(c.lake && c.lake.url) || "https://data.wa.gov/d/6fex-3r7d" };
    if (c.kind === "slack") return { label: "NOAA currents", url: "https://tidesandcurrents.noaa.gov/noaacurrents/Predictions?id=" + encodeURIComponent((c.slack && c.slack.id) || "") };
    if (c.kind === "run") {
      var list = Array.isArray(c.sources) ? c.sources : [];
      var src = list.filter(function (s) { return s && s.kind === "agency" && safeURL(s.url); })[0] || list.filter(function (s) { return s && safeURL(s.url); })[0];
      if (src) return { label: hostTag(src) + " · run timing", url: safeURL(src.url) };
      return { label: "WDFW regulations", url: "https://wdfw.wa.gov/fishing/regulations" };
    }
    return null;
  }

  function paintCards(view) {
    var mode = activity();
    if (mode === "clam" || mode === "crab") {
      cardsEl.innerHTML = mode === "clam"
        ? '<div class="hot-empty"><p>Select a beach. Check both the season and health status before harvesting.</p><a class="hot-src-link" href="https://wdfw.wa.gov/places-to-go/shellfish-beaches" target="_blank" rel="noopener noreferrer">WDFW beach seasons ↗</a> · <a class="hot-src-link" href="https://doh.wa.gov/community-and-environment/shellfish/beach-closures" target="_blank" rel="noopener noreferrer">WA DOH closures ↗</a></div>'
        : '<div class="hot-empty"><p>Verify the season and area before setting a pot.</p><a class="hot-src-link" href="https://wdfw.wa.gov/fishing/shellfishing-regulations/crab" target="_blank" rel="noopener noreferrer">WDFW crab areas ↗</a></div>';
      return;
    }
    if (!items.length) {
      cardsEl.innerHTML = '<div class="hot-empty"><p>Nothing stands out in the app\'s data for this time. Try another day or open the full calendar.</p>' +
        '<button type="button" class="hot-empty-btn" data-open-runs="1">Open run calendar ▸</button></div>';
      return;
    }
    cardsEl.innerHTML = items.map(function (c, i) {
      var k, b, s, color, src = cardSource(c);
      if (c.kind === "report") {
        color = COLORS[c.species] || COLORS.report;
        k = esc(cap(c.species)) + " <em>· catch report</em>";
        b = esc(c.label || ("Area " + c.area + (AREA_NAMES[c.area] ? " · " + AREA_NAMES[c.area] : "")));
        s = "<strong>" + esc(c.per < 0.1 ? c.per.toFixed(2) : c.per.toFixed(1)) + " " + esc(c.species) + " per angler</strong> (" + esc(c.fish) + " fish, " + esc(c.anglers) + " anglers) · last " + c.days + " days" + (c.date ? " · latest " + esc(niceISO(c.date)) : "");
      } else if (c.kind === "run") {
        color = c.run.color || COLORS[c.run.species];
        k = esc(cap(c.run.species)) + " <em>· " + esc(STRENGTH[c.strength] || "") + "</em>";
        b = esc(c.run.name);
        var mt = monthsText(c.months), at = areasText(c.units, c.where);
        var eUnit = c.waterId ? "water:" + c.waterId : (c.units && c.units.length === 1 ? c.units[0] : "");
        s = esc(at) + (mt ? " · " + esc(mt) : "") + (c.slack ? "<br>" + slackText(c.slack, true) : "") + esc(emergencyHint(eUnit, view));
        if (c.waterId) {
          k = esc(cap(c.run.species)) + " <em>· seasonal pattern</em>";
          s += " · Verify WDFW rules for this water.";
        }
      } else if (c.kind === "hatch") {
        color = COLORS[c.h.species] || COLORS.report;
        k = esc(cap(c.h.species === "trout" ? "trout" : c.h.species)) + " <em>· hatchery trap</em>";
        b = esc(c.h.fish) + " arriving";
        s = "<strong>" + esc(c.h.count) + "</strong> at " + esc(c.h.facility) + " (" + esc(c.h.water) + ") · 7-day trap count, not river totals" + (c.h.latest ? " · latest " + esc(c.h.latest) : "");
      } else if (c.kind === "lake") {
        color = COLORS.trout;
        var ago = c.lake.ago === 0 ? "today" : c.lake.ago === 1 ? "yesterday" : c.lake.ago + " days ago";
        k = "Trout <em>· stocked " + esc(ago) + "</em>";
        b = esc(c.lake.name);
        s = "<strong>" + esc(c.lake.fish.toLocaleString("en-US")) + " " + esc(c.lake.species.join(", ").toLowerCase()) + "</strong> planted in the last week" + (c.lake.county ? " · " + esc(c.lake.county) + " Co." : "");
      } else {
        color = COLORS.slack;
        k = "Daylight slack" + (c.slack.label ? " <em>· " + esc(c.slack.label) + "</em>" : "");
        b = esc(c.slack.spot);
        s = slackText(c.slack, false);
      }
      var foot = src && src.url ? '<div class="hot-foot"><a class="hot-src-link" href="' + esc(src.url) + '" target="_blank" rel="noopener noreferrer">' + esc(src.label) + " ↗</a></div>" : "";
      return '<article class="hot-card" style="--c:' + esc(color) + '"><button type="button" class="hot-main" data-i="' + i + '"><span class="k">' + k + '<span class="hot-go" aria-hidden="true">▸</span></span><b>' + b + "</b><small>" + s + "</small></button>" + foot + "</article>";
    }).join("");
  }
  cardsEl.addEventListener("click", function (e) {
    if (e.target.closest("[data-open-runs]")) {
      openCalendar();
      return;
    }
    var el = e.target.closest(".hot-main"), c = el && items[+el.dataset.i];
    if (!c) return;
    var S = window.SalishSpecies;
    var point = function (id) { if (S && S.focus) S.focus(id); else if (S && S.select && !anyPicks()) S.select(id); };
    if (c.kind === "report") {
      point(c.species);
      if (window.SalishReports && typeof window.SalishReports.open === "function") { try { window.SalishReports.open(); } catch (err) { /* optional */ } }
    } else if (c.kind === "run") {
      if (c.waterId) {
        if (window.SalishWaters && window.SalishWaters.openWater) window.SalishWaters.openWater(c.waterId);
        return;
      }
      point(c.run.species);
      if (window.SalishRuns && window.SalishRuns.openRun) window.SalishRuns.openRun(c.run.id);
      else if (c.slack && window.SalishOpenCurrent) window.SalishOpenCurrent(c.slack.id);
    } else if (c.kind === "hatch") {
      point(c.h.species);
      var Wt = window.SalishWaters, wl = Wt && Wt.waters ? Wt.waters().filter(function (w) { return w.id === c.h.water_id; })[0] : null;
      if (Wt && wl && wl.lat != null) Wt.openCard(wl.id); else if (Wt) Wt.openWater(c.h.water_id);
    } else if (c.kind === "lake") {
      var St = window.SalishStocking;
      if (St) { St.show(true); St.openWater(c.lake.id); }
    } else if (window.SalishOpenCurrent) window.SalishOpenCurrent(c.slack.id);
  });

  var SUN_I = '<svg viewBox="0 0 24 24" fill="none" stroke="#F2C46B" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>';
  var MOON_I = '<svg viewBox="0 0 24 24"><path d="M15.5 3.5a8.5 8.5 0 1 0 5 13.6A7 7 0 0 1 15.5 3.5Z" fill="#D7DEE5"/></svg>';
  var WIND_I = '<svg viewBox="0 0 24 24" fill="none" stroke="#9FD3C7" stroke-width="2" stroke-linecap="round"><path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/></svg>';
  function paintCond(view) {
    var s = sun(dayStart(view) + 12 * HOUR, SEA.lat, SEA.lon), m = moon(view);
    var W = window.SalishWeather, w = W && W.day ? W.day() : null, h = "";
    h += "<span>" + SUN_I + esc(clock(s.rise)) + " – " + esc(clock(s.set)) + "</span>";
    h += "<span>" + MOON_I + esc(m.name) + (m.big ? " · bigger swings" : "") + "</span>";
    var windTxt = w && W && W.formatWind ? W.formatWind(w) : (w && w.wlo != null && (!w.degraded || w.asOf) ? (w.wdir ? w.wdir + " " : "") + (w.wlo === w.whi ? w.wlo : w.wlo + "–" + w.whi) + " kt" + (w.degraded && w.asOf ? " (saved " + w.asOf + ")" : "") : "");
    if (windTxt) h += "<span>" + WIND_I + "NWS forecast " + esc(windTxt) + "</span>"; // a forecast: never shown as an observation
    // Advisories live in one place only: the weather strip at the top (design audit R4).
    condEl.innerHTML = h;
    condEl.setAttribute("aria-label", "Daylight " + clock(s.rise) + " to " + clock(s.set) + ", " + m.name + (windTxt ? ", NWS forecast wind " + windTxt : "") + (w && w.alerts && w.alerts.length ? ", " + w.alerts[0].event : "") + ". Show forecast.");
  }
  condEl.addEventListener("click", function () { var s = document.getElementById("wxStrip"); if (s && !s.hidden) s.click(); });

  // A bar at the top of any spot card while viewing another time.
  window.addEventListener("salish:card", function (e) {
    var el = e.detail && e.detail.el, body = el && el.querySelector(".body");
    if (!body || T.live() || body.querySelector(".tm-cardbar")) return;
    var bar = document.createElement("div");
    bar.className = "tm-cardbar";
    bar.innerHTML = "<span>Viewing " + esc(longWhen(T.now())) + '</span><button type="button">Back to now</button>';
    bar.querySelector("button").addEventListener("click", backToNow);
    body.insertBefore(bar, body.firstChild);
  });

  // ---- wire ----
  function hotTitle(t) { return "Typical " + new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "long" }) + " runs & patterns"; }
  function all() {
    var live = T.live();
    if (oldH) oldH.textContent = live ? "Right now" : "At that time";
    // The month the cards are worked out for (the viewed day, Pacific): typical runs and patterns, not today's catch.
    document.getElementById("hotTitle").textContent = hotTitle(T.now());
    paintDays(); paintHour(); compute();
    var bar = document.querySelector("#card .tm-cardbar");
    if (bar) { if (live) bar.remove(); else bar.querySelector("span").textContent = "Viewing " + longWhen(T.now()); }
  }
  T.onChange(all);
  all();
  window.addEventListener("salish:predictions", compute);
  document.addEventListener("salishruns:ready", compute);
  if (window.SalishStocking && window.SalishStocking.ready) window.SalishStocking.ready.then(compute);
  window.addEventListener("salish:conditions", compute); // conditions.js: hatchery trap counts
  if (window.SalishWaters && window.SalishWaters.ready) window.SalishWaters.ready.then(compute);
  window.addEventListener("salish:reports", compute); // reports.js may announce itself
  window.addEventListener("salish:species", compute);
  window.addEventListener("salish:activity", compute);
  window.addEventListener("salish:plan", compute);
  window.addEventListener("popstate", compute);
  window.addEventListener("salish:innow", compute);
  window.addEventListener("salish:weather", function () { paintCond(T.now()); });
  // Weather and reports arrive on their own; refresh the line and, when live, the clock.
  var polls = 0, poll = setInterval(function () {
    paintCond(T.now());
    if (++polls > 20 || (window.SalishWeather && window.SalishWeather.day && window.SalishWeather.day())) { clearInterval(poll); compute(); }
  }, 3000);
  window.SalishToday = { hotTitle: hotTitle, areasText: areasText, bestSlackFor: bestSlackFor, cardSource: cardSource };
  setInterval(function () { if (T.live() && !document.hidden) { paintDays(); paintHour(); compute(); } }, 60000);
})();
