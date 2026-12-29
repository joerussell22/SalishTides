// Map, GPS and cards share the same selected point. A station's position is
// never the origin for another service. No default station or location cache.
(function () {
  "use strict";
  var LIMIT_KM = 25;

  function own(table, key) {
    return table && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;
  }
  function validPoint(p) {
    return p && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 &&
      Number.isFinite(p.lon) && Math.abs(p.lon) <= 180;
  }
  function km(a, b) {
    var r = Math.PI / 180;
    var h = Math.sin((a.lat - b.lat) * r / 2) ** 2 +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((a.lon - b.lon) * r / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function confirmed(row) {
    return row && row.verified === true && !row.ambiguous &&
      typeof row.basin_id === "string" && /^[a-z0-9][a-z0-9:_-]*$/i.test(row.basin_id) &&
      !/^(unknown|unverified|ambiguous|none|null|n-a)$/i.test(row.basin_id);
  }

  // The caller resolves an exact regulatory unit from the selected feature
  // or an unambiguous polygon. An unavailable segment never inherits a parent.
  function unitKey(point) {
    var freshwater = ["lake", "reservoir", "river", "water"].some(function (kind) {
      return point.type === kind || point.kind === kind;
    });
    var water = point.water_id || (freshwater && point.id);
    if (point.segment_id != null && !point.segment_id) return null;
    var area = point.marine_area && "ma:" + point.marine_area;
    var key = point.segment_id || point.unit_id || (water && "water:" + water) || area;
    if (typeof key !== "string" || !/^(water|ma):[a-z0-9-]+([/#][a-z0-9-]+)?$/.test(key)) return null;
    var root = key.split(/[\/#]/)[0];
    if (water && root !== "water:" + water) return null;
    if (freshwater && !key.startsWith("water:")) return null;
    if (area && key.startsWith("ma:") && root !== area) return null;
    if (point.segment_id && point.unit_id && point.unit_id !== root && point.unit_id !== key) return null;
    return key;
  }

  // registry.units[unit_id] = { verified:true, basin_id, kind, ... }
  // registry.stations[service][station_id] = { verified:true, basin_id }
  // A unit's optional current/tide/wind arrays further restrict eligible IDs.
  // Only a reviewed registry can grant affinity. Distance and names cannot.
  // feeds = { predictions, live, now } with now in UTC milliseconds.
  function resolve(point, feeds, registry, capsKm) {
    var result = { current: null, tide: null, wind: null, pair: false };
    if (!validPoint(point) || point.verified === false || point.ambiguous || !registry || !feeds) return result;
    var key = unitKey(point), unit = key && own(registry.units, key);
    if (!confirmed(unit) || !["marine", "tidal", "freshwater"].includes(unit.kind)) return result;
    if (point.basin_id != null && point.basin_id !== unit.basin_id) return result;
    if (key.startsWith("water:") && unit.kind === "marine") return result;
    if (unit.kind !== "freshwater" && (["lake", "reservoir"].includes(point.type) ||
        ["lake", "reservoir"].includes(point.kind))) return result;
    var predictions = feeds.predictions || {}, live = feeds.live || {};
    function pick(service, table) {
      var verified = own(registry.stations, service);
      var restricted = Object.prototype.hasOwnProperty.call(unit, service);
      var cap = own(capsKm, service);
      if (cap == null) cap = LIMIT_KM;
      if (!verified || !table || !Number.isFinite(cap) || cap < 0) return null;
      var best = null;
      Object.keys(table).forEach(function (id) {
        var link = own(verified, id), st = table[id];
        if (!id || !confirmed(link) || link.basin_id !== unit.basin_id) return;
        if (restricted && (!Array.isArray(unit[service]) || !unit[service].includes(id))) return;
        if (!validPoint(st) || st.status !== "ok" || (st.station_id != null && st.station_id !== id)) return;
        if (st.basin_id != null && st.basin_id !== unit.basin_id) return;
        if (service === "wind") {
          var time = Date.parse(st.observed_utc), built = Date.parse(live.generated_utc);
          if (!Number.isFinite(st.wind_kt) || st.wind_kt < 0 || !Number.isFinite(time) ||
              !Number.isFinite(built) || !Number.isFinite(feeds.now) || time > built || time > feeds.now ||
              !Number.isFinite(live.stale_after_h) || live.stale_after_h <= 0 ||
              feeds.now - time > live.stale_after_h * 3600000) return;
        } else if (!Array.isArray(st.events) || !st.events.length) return;
        var distance = km(point, st);
        if (distance > Math.min(cap, LIMIT_KM)) return;
        if (!best || distance < best.km || (distance === best.km && id < best.id)) {
          best = { id: id, st: st, km: distance };
        }
      });
      return best;
    }
    if (unit.kind !== "freshwater" && !predictions.__fromCache) {
      result.current = pick("current", predictions.currents);
      result.tide = pick("tide", predictions.tides);
      result.pair = !!(result.current && result.tide &&
        km(result.current.st, result.tide.st) <= LIMIT_KM);
    }
    result.wind = pick("wind", live.stations);
    return result;
  }
  // WDFW area polygons are the local source of station identity. Shore-access
  // points may sit on land, so use their recorded marine_area when present.
  var basin = {"1":"outer_coast","2":"outer_coast","2-1":"outer_coast","2-2":"outer_coast",
    "3":"outer_coast","4":"outer_coast","5":"strait","6":"strait","7":"san_juan",
    "8-1":"whidbey","8-2":"whidbey","9":"admiralty","10":"central_sound",
    "11":"central_sound","12":"hood_canal","13":"south_sound"};
  function inside(ring, p) {
    var odd = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > p.lat) !== (b[1] > p.lat) &&
          p.lon < a[0] + (b[0] - a[0]) * (p.lat - a[1]) / (b[1] - a[1])) odd = !odd;
    }
    return odd;
  }
  function build(geo, predictions) {
    var units = {}, stations = {current:{},tide:{}}, polygons = [];
    Object.keys(basin).forEach(function (ma) {
      units["ma:" + ma] = {kind:"marine", basin_id:basin[ma], verified:true};
    });
    ((geo && geo.features) || []).forEach(function (f) {
      var g = f.geometry, ma = String(f.properties.area);
      if (!own(basin, ma) || !g) return;
      (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).forEach(function (rings) {
        var box = [180,90,-180,-90];
        rings[0].forEach(function (p) {
          box[0] = Math.min(p[0],box[0]); box[1] = Math.min(p[1],box[1]);
          box[2] = Math.max(p[0],box[2]); box[3] = Math.max(p[1],box[3]);
        });
        polygons.push({box:box, rings:rings, ma:ma});
      });
    });
    function area(p) {
      if (!validPoint(p)) return null;
      var hit = null;
      for (var i = 0; i < polygons.length; i++) {
        var q = polygons[i], b = q.box;
        if (p.lon < b[0] || p.lat < b[1] || p.lon > b[2] || p.lat > b[3]) continue;
        if (!inside(q.rings[0], p) || q.rings.slice(1).some(function (r) { return inside(r,p); })) continue;
        if (hit && basin[hit] !== basin[q.ma]) return null;
        hit = q.ma;
      }
      return hit;
    }
    ["current","tide"].forEach(function (service) {
      var rows = predictions[service + "s"] || {};
      Object.keys(rows).forEach(function (id) {
        var ma = area(rows[id]);
        if (ma) stations[service][id] = {verified:true, basin_id:basin[ma]};
      });
    });
    return function (p) {
      var empty = {current:null, tide:null, pair:false};
      if (!validPoint(p) || /^(lake|water|river|pond|reservoir|stream)$/i.test(p.water_type || p.kind || p.type)) return empty;
      var ma = p.marine_area || p.ma_code || area(p);
      if (!ma) return empty;
      ma = String(ma).replace(/^MA/i,"");
      if (!own(basin,ma)) return empty;
      return resolve(Object.assign({},p,{marine_area:ma}), {predictions:predictions}, {units:units, stations:stations});
    };
  }
  window.SalishStationAffinity = { resolve: resolve, build: build };
})();
