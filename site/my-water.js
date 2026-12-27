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
    note.type = "text"; note.maxLength = 200; note.placeholder = "Add a note";
    ["change", "blur"].forEach(function (ev) { note.addEventListener(ev, function () { commit(r); }); });
    cell(tr, "td", note);
    go.href = "./map#wp=" + encodeURIComponent(id); go.textContent = "Show on map"; // the id only: no coordinates in a link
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
      if (r.note.value !== r.shown) lost.push(r.th.textContent + " was removed in another tab. Its unsaved note: " + text);
      r.tr.remove();
    });
    rows.forEach(function (r, i) {
      var w = list[i], name = w.name || "Waypoint";
      if (body.children[i] !== r.tr) body.insertBefore(r.tr, body.children[i] || null);
      r.th.textContent = name;
      r.pos.textContent = decimal ? w.lat.toFixed(5) + ", " + w.lon.toFixed(5) : ddm(w.lat, w.lon);
      r.note.setAttribute("aria-label", "Notes for " + name);
      if (r.note.value === r.shown && r.shown !== (w.notes || "")) { r.note.value = w.notes || ""; r.shown = r.note.value; }
    });
    if (lost.length) $("mwSaid").textContent = lost.join(" ");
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
  window.addEventListener("storage", function (e) { if (e.key === WP || e.key === null) paint(); }); // null: all storage was cleared
  paint();
  fetch("./data/predictions.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (p) { stations(p.currents); })
    .catch(function () {
      var saved = read(HOME, null);
      $("mwHome").options[0].textContent = saved ? saved.name : "Stations unavailable";
      $("mwHomeNote").textContent = "NOAA stations are unavailable right now." + (saved ? " Your saved Home Water is kept." : "");
    });
})();
