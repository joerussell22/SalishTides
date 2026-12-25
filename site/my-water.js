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
  function saveNote(w, text) { // read again first: the map may be open in another tab
    var list = points(), hit = list.filter(function (x) { return x && x.id === w.id; })[0];
    if (hit) hit.notes = text;
    $("mwSaid").textContent = hit && write(WP, list) ? "Note saved on this device." : "Could not save the note on this device.";
  }
  function paint() {
    var list = points().filter(usable), body = $("mwTable").tBodies[0];
    body.textContent = "";
    list.forEach(function (w) {
      var tr = body.insertRow(), name = w.name || "Waypoint", note = document.createElement("input"), go = document.createElement("a");
      cell(tr, "th", name).scope = "row";
      cell(tr, "td", decimal ? w.lat.toFixed(5) + ", " + w.lon.toFixed(5) : ddm(w.lat, w.lon)).className = "mw-pos";
      note.type = "text"; note.maxLength = 200; note.value = w.notes || ""; note.placeholder = "Add a note";
      note.setAttribute("aria-label", "Notes for " + name);
      note.addEventListener("change", function () { saveNote(w, note.value.trim()); });
      cell(tr, "td", note);
      go.href = "./map#wp=" + encodeURIComponent(w.id); go.textContent = "Show on map"; // the id only: no coordinates in a link
      cell(tr, "td", go);
    });
    $("mwTable").hidden = !list.length; $("mwEmpty").hidden = !!list.length; $("mwGpx").disabled = !list.length;
  }
  function stations(cur) {
    var sel = $("mwHome"), saved = read(HOME, null), ids = Object.keys(cur || {});
    if (!ids.length) throw new Error("no stations");
    sel.textContent = "";
    sel.add(new Option("None (Puget Sound view)", ""));
    ids.forEach(function (id) { sel.add(new Option(cur[id].spot + (cur[id].status === "ok" ? "" : " (no predictions right now)"), id)); });
    sel.value = saved && cur[saved.id] ? saved.id : "";
    sel.disabled = false;
    function say() {
      var s = cur[sel.value];
      $("mwHomeNote").textContent = s ? "NOAA current station " + sel.value + ": " + s.station_name + ". The live map opens here." : "The live map opens on Puget Sound.";
    }
    sel.addEventListener("change", function () {
      var s = cur[sel.value], ok = write(HOME, s ? { id: sel.value, name: s.spot, lat: s.lat, lon: s.lon } : null);
      if (ok) say(); else $("mwHomeNote").textContent = "Could not save on this device.";
    });
    say();
  }
  $("mwUnits").addEventListener("click", function () { decimal = !decimal; this.setAttribute("aria-pressed", String(decimal)); paint(); });
  $("mwGpx").addEventListener("click", function () {
    var url = URL.createObjectURL(new Blob([gpx(points(), new Date().toISOString())], { type: "application/gpx+xml" })), a = document.createElement("a");
    a.href = url; a.download = "salishtides-waypoints.gpx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    $("mwSaid").textContent = "GPX file saved. Planning only, not navigation.";
  });
  window.addEventListener("storage", function (e) { if (e.key === WP) paint(); });
  paint();
  fetch("./data/predictions.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (p) { stations(p.currents); })
    .catch(function () {
      var saved = read(HOME, null);
      $("mwHome").options[0].textContent = saved ? saved.name : "Stations unavailable";
      $("mwHomeNote").textContent = "NOAA stations are unavailable right now." + (saved ? " Your saved Home Water is kept." : "");
    });
})();
