// Local context for a dropped or saved waypoint. No point lookup over the network.
// The WDFW export is simplified to 0.0005 degrees. Keep an 80 m uncertainty margin.
// Reference only. No snap, ownership, fishing status, navigation or safe-access inference.
(function () {
  "use strict";
  var rules = "https://wdfw.wa.gov/fishing/regulations";
  var park = "https://www.kentwa.gov/departments/kent-parks/parks-places/parks-trails/three-friends-fishing-hole";
  // Park centre only. © OpenStreetMap contributors via https://mapcarta.com/W1253006852
  var kent = [-122.26424, 47.42235];
  function point(p) {
    return Array.isArray(p) && Number.isFinite(p[0]) && Math.abs(p[0]) <= 180 &&
      Number.isFinite(p[1]) && Math.abs(p[1]) <= 90;
  }
  function metres(p, q) {
    return [(q[0] - p[0]) * 111320 * Math.cos(p[1] * Math.PI / 180), (q[1] - p[1]) * 111320];
  }
  // Even/odd crossing with an explicit distance check, including holes and shared edges.
  function ring(p, r, margin) {
    if (!Array.isArray(r) || r.length < 4 || !r.every(point)) throw Error("Bad ring");
    var last = r[r.length - 1], inside = false;
    if (r[0][0] !== last[0] || r[0][1] !== last[1]) throw Error("Unclosed ring");
    var a = metres(p, r[0]);
    for (var i = 1; i < r.length; i++) {
      var b = metres(p, r[i]), dx = b[0] - a[0], dy = b[1] - a[1];
      var t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(a[0] + t * dx, a[1] + t * dy) <= margin) return 2;
      if ((a[1] > 0) !== (b[1] > 0) && a[0] - a[1] * dx / dy > 0) inside = !inside;
      a = b;
    }
    return inside ? 1 : 0;
  }
  function areaAt(p, data, accuracy) {
    if (!point(p) || !data || data.status !== "ok" || !Array.isArray(data.features) || !data.features.length) return "unavailable";
    var matches = [], edge = false, margin = 80 + (Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 0);
    try {
      data.features.forEach(function (f) {
        var g = f.geometry, props = f.properties;
        var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        if (!polys.length || !props.area || !props.name) throw Error("Bad feature");
        polys.forEach(function (poly) {
          if (!poly.length) throw Error("Empty polygon");
          var hits = poly.map(function (r) { return ring(p, r, margin); });
          if (hits.includes(2)) edge = true;
          if (hits[0] === 1 && !hits.slice(1).includes(1)) matches.push(props);
        });
      });
    } catch (_) { return "unavailable"; }
    if (edge || matches.length > 1) return "boundary";
    return matches[0] || "unmatched";
  }
  function nearby(p, places, waters) {
    var refs = [];
    function add(q, name, kind, limit, url) {
      if (!point(p) || !point(q) || !name) return;
      var distance = Math.hypot.apply(null, metres(p, q));
      if (distance <= limit) refs.push({ name: name, kind: kind, distance: distance, url: url });
    }
    add(kent, "Three Friends Fishing Hole", "park center", 600, park);
    if (places && (!places.status || places.status === "ok") && Array.isArray(places.features)) places.features.forEach(function (f) {
      var a = f && f.properties;
      if (a && f.geometry && f.geometry.type === "Point" && ["beach", "pier", "launch"].includes(a.kind))
        add(f.geometry.coordinates, a.name, /preserve/i.test(a.name) ? "map reference" : a.kind, 500, a.source_url);
    });
    if (waters && (!waters.status || waters.status === "ok") && Array.isArray(waters.waters)) waters.waters.forEach(function (w) {
      if (w && w.type === "lake" && w.coords && w.coords.point === "lake point")
        add([w.lon, w.lat], w.name, "lake reference", 2000, w.coords.url);
    });
    return refs.sort(function (a, b) { return a.distance - b.distance; })[0];
  }
  if (typeof module === "object" && module.exports) module.exports = { areaAt: areaAt, nearby: nearby };
  if (typeof window === "undefined") return;

  function link(parent, title, url) {
    var a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = title + " ↗";
    if (title === "Changes") a.setAttribute("aria-label", "WDFW emergency rule changes");
    parent.appendChild(a);
  }
  function read(name) {
    return Promise.resolve().then(function () { return window.fetchOnce("./data/" + name); }).catch(function () { return null; });
  }
  // One listener for the active waypoint. Every card opening retires its predecessor.
  var recover;
  window.addEventListener("salish:online", function () { if (recover) recover(); });
  window.addEventListener("salish:card", function (event) {
    recover = null;
    var d = event.detail || {}, el = d.el, p = [d.lon, d.lat];
    if (!el || !el.querySelector(".wp-top")) return;
    var coords = el.querySelector(".body .wp-coord");
    if (!coords) return;
    var old = el.querySelector(".wp-context");
    if (old) old.remove();
    if (!point(p)) return;
    var host = document.createElement("div");
    host.className = "wp-context sub"; host.setAttribute("aria-live", "polite");
    host.textContent = "Checking map references…";
    coords.after(host);
    var loaded = [null, null, null];
    var files = ["marine_areas.geojson", "places.geojson", "waters.json"];
    var pending = [], generation = 0, offline = false;
    var timer;
    function active() {
      return recover === retry && !el.hidden && host.isConnected !== false && el.contains(host);
    }
    function render(data) {
      if (!active()) return;
      var area = areaAt(p, data[0], d.accuracy), ref = nearby(p, data[1], data[2]);
      var regional = typeof area === "object";
      var heading = document.createElement("strong"), note = document.createElement("div"), sources = document.createElement("div");
      heading.textContent = regional ? "Marine Area " + area.area + " · " + area.name :
        area === "boundary" ? "Near a mapped edge · verify the area" :
        area === "unavailable" ? "Area lookup unavailable" : ref ? "Nearby · " + ref.name : "Water unverified at this pin";
      offline = window.navigator.onLine === false;
      if (offline) heading.append(" · Offline");
      else if (data.some(function (v) { return v && v.__fromCache; })) heading.append(" · Cached map");
      note.textContent = regional ? "Map reference only. Check local limits." : "Check the exact reach or shoreline.";
      if (ref) {
        var dist = ref.distance < 50 ? "within 50 m" : "about " + Math.round(ref.distance / 10) * 10 + " m";
        var label = area === "unmatched" ? ref.kind[0].toUpperCase() + ref.kind.slice(1) : ref.name + " · " + ref.kind;
        note.textContent = label + " " + dist + " in a straight line. " +
          (ref.url === park ? "Bank route and casting room unverified." : "Access at your pin is unverified.");
      } else if (!data[1] || !data[2]) note.append(" Nearby lookup incomplete.");
      sources.className = "src";
      var areaUrl = regional && /^https:\/\/wdfw\.wa\.gov\/fishing\/locations\/marine-areas\/[a-z0-9-]+$/.test(area.wdfw_url) ? area.wdfw_url : rules;
      link(sources, areaUrl === rules ? "WDFW rules" : "WDFW area", areaUrl);
      link(sources, "Changes", rules + "/emergency-rules");
      if (ref && /^https:\/\/(?:[a-z0-9.-]+\.wa\.gov|www\.kentwa\.gov|www\.seattle\.gov|snohomishcountywa\.gov)\//.test(ref.url)) {
        link(sources, ref.url === park ? "Kent Parks" : "Source", ref.url);
      }
      if (ref && ref.url === park) {
        var credit = document.createElement("small");
        credit.textContent = "Park location © OpenStreetMap contributors";
        host.replaceChildren(heading, note, sources, credit);
      } else host.replaceChildren(heading, note, sources);
    }
    function load(file, i) {
      if (loaded[i] || pending[i]) return;
      var started = generation;
      if (!pending.some(Boolean)) timer = setTimeout(function () { timer = null; render(loaded); }, 5000);
      pending[i] = true;
      read(file).then(function (result) {
        // A reconnect can precede rejection of the old, shared fetchOnce promise.
        pending[i] = false;
        if (!pending.some(Boolean)) { clearTimeout(timer); timer = null; }
        if (!active()) return;
        if (!result && started !== generation && window.navigator.onLine !== false) { load(file, i); return; }
        loaded[i] = result;
        if (timer === null) render(loaded);
      });
    }
    function retry() {
      if (!active() || window.navigator.onLine === false) return;
      generation++;
      if (offline) render(loaded);
      files.forEach(load);
    }
    recover = retry;
    files.forEach(load);
  });
})();
