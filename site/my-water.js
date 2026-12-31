// My Water, Phase 1 (Master Design 4.8): Home Water, the private waypoints table and one GPX 1.1 file. Everything stays in this
// browser: the waypoints are the live map's own list ("st-waypoints"); Home Water is "st_home_water" {id, name, lat, lon}.
(function () {
  "use strict";
  var WP = "st-waypoints", HOME = "st_home_water";
  function xml(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]; });
  }
  function usable(w) { return !!w && typeof w.lat === "number" && typeof w.lon === "number" && Math.abs(w.lat) <= 90 && Math.abs(w.lon) <= 180; }
  function gpx(list, now) {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      "  <metadata><name>SalishTides waypoints</name><desc>Planning only, not navigation.</desc><time>" + now + "</time></metadata>\n" +
      list.filter(usable).map(function (w) {
        var t = Date.parse(w.t || w.saved_utc);
        return '  <wpt lat="' + w.lat.toFixed(6) + '" lon="' + w.lon.toFixed(6) + '">' + (t ? "<time>" + new Date(t).toISOString() + "</time>" : "") +
          "<name>" + xml(w.name || "Waypoint") + "</name><desc>" + xml((w.notes ? w.notes + " · " : "") + "Planning only, not navigation.") + "</desc></wpt>\n";
      }).join("") + "</gpx>\n";
  }
  function part(v, pos, neg) { // whole thousandths of a minute first, so 59.9996 rolls over to the next degree
    var n = Math.round(Math.abs(v) * 60000), d = Math.floor(n / 60000);
    return d + "° " + ((n - d * 60000) / 1000).toFixed(3).padStart(6, "0") + "' " + (v < 0 ? neg : pos);
  }
  function ddm(lat, lon) { return part(lat, "N", "S") + " " + part(lon, "E", "W"); }
  window.SalishMyWater = { gpx: gpx, ddm: ddm };
  if (!window.document) return;

  var $ = function (id) { return document.getElementById(id); }, decimal = false;
  function read(key, empty) { try { return JSON.parse(localStorage.getItem(key)) || empty; } catch (e) { return empty; } }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function points() { var a = read(WP, []); return Array.isArray(a) ? a : []; }
  function cell(row, tag, child) {
    var td = document.createElement(tag);
    if (typeof child === "string") td.textContent = child; else td.appendChild(child);
    return row.appendChild(td);
  }
  var rows = []; // one per waypoint on screen: {id, tr, th, pos, note, shown}; shown is what its box held when last filled, so anything else is unsaved typing
  function commit(r) { // read again first: the map may be open in another tab. Only this point's note changes
    var text = r.note.value.trim();
    if (rows.indexOf(r) < 0 || r.note.value === r.shown) return;
    var list = points(), hit = list.filter(function (x) { return x && x.id === r.id; })[0];
    if (!hit) return paint(); // removed elsewhere, and its event is still on the way
    hit.notes = text;
    if (write(WP, list)) { r.note.value = text; r.shown = r.note.value; $("mwSaid").textContent = "Note saved on this device."; }
    else $("mwSaid").textContent = "Could not save the note on this device.";
  }
  function newRow(id) {
    var tr = document.createElement("tr"), note = document.createElement("input"), go = document.createElement("a"), r = { id: id, tr: tr, note: note, shown: "" };
    r.th = cell(tr, "th", ""); r.th.scope = "row";
    r.pos = cell(tr, "td", ""); r.pos.className = "mw-pos";
    note.type = "text"; note.maxLength = 200; note.placeholder = "Tide, lure or conditions";
    ["change", "blur"].forEach(function (ev) { note.addEventListener(ev, function () { commit(r); }); });
    cell(tr, "td", note);
    go.href = "./map#wp=" + encodeURIComponent(id); go.textContent = "Show on map"; r.link = go; // the id only: no coordinates in a link
    cell(tr, "td", go);
    return r;
  }
  // Rows are updated in place, never rebuilt: a note being typed keeps its box, focus and text while the rest of the list catches up.
  function paint() {
    var list = points().filter(usable), body = $("mwTable").tBodies[0], old = rows, lost = [];
    rows = list.map(function (w) {
      var i = old.findIndex(function (r) { return r.id === w.id; });
      return i < 0 ? newRow(w.id) : old.splice(i, 1)[0];
    });
    old.forEach(function (r) { // removed elsewhere: it stays removed, and typed words are handed back, not dropped
      var text = r.note.value.trim();
      if (r.note.value !== r.shown) lost.push(r.th.textContent + " was removed in another tab. Copy your unsaved note below.\n" + text);
      r.tr.remove();
    });
    rows.forEach(function (r, i) {
      var w = list[i], name = w.name || "Waypoint";
      if (body.children[i] !== r.tr) body.insertBefore(r.tr, body.children[i] || null);
      r.th.textContent = name;
      r.pos.textContent = decimal ? w.lat.toFixed(5) + ", " + w.lon.toFixed(5) : ddm(w.lat, w.lon);
      r.note.setAttribute("aria-label", "Notes for " + name);
      r.link.setAttribute("aria-label", "Show " + name + " on the chart");
      if (r.note.value === r.shown && r.shown !== (w.notes || "")) { r.note.value = w.notes || ""; r.shown = r.note.value; }
    });
    if (lost.length) $("mwSaid").textContent = lost.join("\n\n");
    ["mwActions", "mwCount", "mwHint"].forEach(function (id) {
      if ($(id)) $(id).hidden = !list.length;
    });
    if ($("mwCount")) $("mwCount").textContent = String(list.length);
    $("mwTable").hidden = !list.length; $("mwEmpty").hidden = !!list.length; $("mwGpx").disabled = !list.length;
  }
  function homeChoices(boot, currents) {
    var choices = Object.create(null);
    (Array.isArray(boot.search) ? boot.search : []).forEach(function (entry) {
      if (!Array.isArray(entry) || !entry[0] || typeof entry[1] !== "string" || !entry[1] || !["hole", "water"].includes(entry[2])) return;
      var place = { name: entry[1], lat: entry[5], lon: entry[6], group: entry[2] === "hole" ? "Salt water" : entry[4] === "river" ? "Rivers" : "Lakes" };
      if (usable(place)) choices[entry[2] + "-" + entry[0]] = place;
    });
    Object.keys(currents || {}).forEach(function (id) {
      var current = currents[id];
      if (usable(current) && typeof current.spot === "string" && current.spot) choices[id] = {
        name: current.spot, lat: current.lat, lon: current.lon, group: "NOAA current stations",
        station: current.station_name || current.spot, unavailable: current.status !== "ok"
      };
    });
    return choices;
  }

  var DATE_UNVERIFIED = "Trip date is unverified — check WDFW emergency rules before going.";
  var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  var homeCatalog = Object.create(null), homeSavedId = "", homeChoicesMap = Object.create(null), homeReady = false, homeWired = false;
  function validDayStr(s) {
    return typeof s === "string" && /^20\d\d-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  }
  function isIncomingDateUnverified() {
    var search = window.location && typeof window.location.search === "string" ? window.location.search : "";
    if (window.SalishMapIntent && typeof window.SalishMapIntent.parseDateQuery === "function") {
      try {
        if (window.SalishMapIntent.parseDateQuery(search).state === "unverified") return true;
      } catch (e) {}
    } else if (search && typeof URLSearchParams === "function") {
      try {
        var q = new URLSearchParams(search);
        if (q.getAll("date_status").indexOf("unverified") >= 0) return true;
        if (q.has("date")) {
          var allDates = q.getAll("date");
          if (allDates.length !== 1 || !validDayStr(allDates[0])) return true;
          var m = MONTHS[Number(allDates[0].slice(5, 7)) - 1];
          var allMonths = q.getAll("month");
          if (allMonths.length > 1 || (allMonths.length === 1 && allMonths[0] !== m)) return true;
        }
      } catch (e) {}
    }
    try {
      var p = window.SalishPlan && typeof window.SalishPlan.get === "function" ? window.SalishPlan.get() : null;
      if (p && p.dateStatus === "unverified") return true;
    } catch (e) {}
    try {
      var ip = window.SalishIntent && typeof window.SalishIntent.read === "function" ? window.SalishIntent.read().plan : null;
      if (ip && ip.dateStatus === "unverified") return true;
    } catch (e) {}
    if (window.SalishEmergency && typeof window.SalishEmergency.resolveTripDate === "function") {
      try {
        var r = window.SalishEmergency.resolveTripDate(null, { useContext: true });
        if (r && !r.ok && r.source !== "month_only") return true;
      } catch (e) {}
    }
    return false;
  }
  function say() {
    var sel = $("mwHome"), note = $("mwHomeNote");
    if (!sel || !note) return;
    if (!homeReady) {
      if (isIncomingDateUnverified()) {
        note.textContent = "The live chart opens on your Home Water. " + DATE_UNVERIFIED;
      }
      return;
    }
    if (sel.disabled) {
      note.textContent = "Water names are unavailable right now. Try again when you’re online." +
        (isIncomingDateUnverified() ? " " + DATE_UNVERIFIED : "");
      return;
    }
    var place = homeChoicesMap[sel.value];
    var base = place
      ? "The chart opens at " + place.name + "." + (place.station ? " NOAA current station " + sel.value + " · " + place.station : "")
      : "Without a home water, the chart uses your last view when available.";
    if (isIncomingDateUnverified()) {
      base += " " + DATE_UNVERIFIED;
    } else if (place && window.SalishEmergency && typeof window.SalishEmergency.evaluate === "function" && /^water-/.test(sel.value)) {
      var eDay = typeof window.SalishEmergency.resolveTripDate === "function"
        ? window.SalishEmergency.resolveTripDate(null, { useContext: true })
        : { ok: true, date: window.SalishEmergency.ptDate && window.SalishEmergency.ptDate(Date.now()) };
      var eOpts = eDay && eDay.ok ? { targetDate: eDay.date } : { targetDate: eDay && eDay.reason === "missing_date" ? "" : "__invalid__" };
      var eRes = window.SalishEmergency.evaluate({ water_id: sel.value.slice(6) }, window.SalishEmergency.getFeed && window.SalishEmergency.getFeed(), eOpts);
      if (eRes && eRes.active && eRes.active.length) base += " WDFW emergency rule active: " + eRes.active[0].title + ".";
      else if (eRes && eRes.scheduled && eRes.scheduled.length) base += " Scheduled WDFW rule change: " + eRes.scheduled[0].title + ".";
      else if (eRes && eRes.coverageWarning) base += " " + eRes.coverageWarning;
      else if (eRes && eRes.status === "unverified") base += " " + (eRes.label || window.SalishEmergency.UNVERIFIED_COPY || DATE_UNVERIFIED);
    }
    note.textContent = base;
  }
  function restoreHome() {
    var sel = $("mwHome"), saved = read(HOME, null);
    homeChoicesMap = Object.assign(Object.create(null), homeCatalog);
    // Keep a home station selectable when the prediction feed is offline.
    if (usable(saved) && saved.id && typeof saved.name === "string" && saved.name && !homeChoicesMap[saved.id]) {
      homeChoicesMap[saved.id] = { name: saved.name, lat: saved.lat, lon: saved.lon, group: "Saved in this browser" };
    }
    sel.textContent = "";
    sel.add(new Option("No home water", ""));
    var ids = Object.keys(homeChoicesMap).sort(function (a, b) {
      return homeChoicesMap[a].name.localeCompare(homeChoicesMap[b].name);
    });
    ["Saved in this browser", "NOAA current stations", "Salt water", "Rivers", "Lakes"].forEach(function (group) {
      var section = document.createElement("optgroup");
      section.label = group;
      ids.forEach(function (id) {
        var place = homeChoicesMap[id];
        if (place.group === group) section.appendChild(new Option(place.name + (place.unavailable ? " (no predictions right now)" : ""), id));
      });
      if (section.children.length) sel.appendChild(section);
    });
    homeSavedId = saved && homeChoicesMap[saved.id] ? saved.id : "";
    sel.value = homeSavedId;
    sel.disabled = !ids.length;
    homeReady = true;
    say();
  }
  function stations(catalog) {
    homeCatalog = catalog || Object.create(null);
    var sel = $("mwHome");
    if (!homeWired) {
      homeWired = true;
      sel.addEventListener("change", function () {
        var s = homeChoicesMap[sel.value], ok = write(HOME, s ? { id: sel.value, name: s.name, lat: s.lat, lon: s.lon } : null);
        if (ok) { homeSavedId = sel.value; say(); }
        else { sel.value = homeSavedId; $("mwHomeNote").textContent = "Could not save this change in your browser."; }
      });
      window.addEventListener("storage", function (e) {
        if (e.key === HOME || e.key === null) restoreHome();
      });
    }
    restoreHome();
  }
  $("mwUnits").addEventListener("click", function () { decimal = !decimal; this.setAttribute("aria-pressed", String(decimal)); paint(); });
  $("mwGpx").addEventListener("click", function () {
    var url = URL.createObjectURL(new Blob([gpx(points(), new Date().toISOString())], { type: "application/gpx+xml" })), a = document.createElement("a");
    a.href = url; a.download = "salishtides-waypoints.gpx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    $("mwSaid").textContent = "GPX download requested. Keep this file private.";
  });
  window.addEventListener("storage", function (e) { if (e.key === WP || e.key === null) paint(); }); // null: all storage was cleared
  paint();
  function readFeed(file) {
    return fetch("./data/" + file).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).catch(function () { return {}; });
  }
  function loadCatalog() {
    readFeed("boot.json").then(function (boot) {
      if (Array.isArray(boot.available_feeds) && !boot.available_feeds.includes("predictions.json")) {
        stations(homeChoices(boot, {}));
        return;
      }
      readFeed("predictions.json").then(function (p) { stations(homeChoices(boot, p.currents)); });
    });
  }
  function refreshEmergency(force) {
    if (window.SalishEmergency && typeof window.SalishEmergency.loadFeed === "function") {
      window.SalishEmergency.loadFeed(null, force ? { force: true, fromReconnect: true } : undefined)
        .then(function () { say(); })
        .catch(function () { say(); });
    }
  }
  window.addEventListener("online", function () {
    say();
    refreshEmergency(true);
    if ($("mwHome") && $("mwHome").disabled) loadCatalog();
  });
  window.addEventListener("offline", function () {
    if (window.SalishEmergency && typeof window.SalishEmergency.setFeed === "function") {
      window.SalishEmergency.setFeed(null);
    }
    say();
  });
  window.addEventListener("popstate", function () { say(); });
  window.addEventListener("salish:plan", function () { say(); });
  say();
  refreshEmergency(false);
  loadCatalog();
})();
