/* Public catalogue lookups only. Location, trip and waypoint state are never
   used as sources for the outgoing title, coordinates or destination. */
(function () {
  "use strict";
  // Resolve paths from the shipped script. The page URL may carry a pin, an
  // unrelated spot, private query fields, or a fragment from an earlier visit.
  function deployment() {
    try {
      var script = new URL(document.currentScript.src);
      if (script.origin !== window.location.origin || script.username || script.password ||
          !/^https?:$/.test(script.protocol) ||
          !/^\/(?:[a-zA-Z0-9_-]+\/)*public-share\.js$/.test(script.pathname)) return null;
      return new URL("./", script).href;
    } catch (e) { return null; }
  }
  var base = deployment();

  function listed(item) {
    return !!item && typeof item === "object" && !Array.isArray(item) &&
      (item.private === undefined || item.private === false) &&
      (item.public === undefined || item.public === true) &&
      (item.is_private === undefined || item.is_private === false) &&
      (item.is_public === undefined || item.is_public === true) &&
      (item.visibility === undefined || item.visibility === "public");
  }
  function slug(id) {
    return typeof id === "string" && id.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) &&
      !/(?:waypoint|(?:^|-)(?:private|wp|pin|lat|lng|lon|gps|token|secret)(?:-|$))/i.test(id);
  }
  function label(name) {
    return typeof name === "string" && name === name.trim() && name.length <= 140 &&
      /^[\p{L}\p{M}0-9 &().,'’/-]+$/u.test(name) && !/(?:\d+\.\d+|private|waypoint)/i.test(name);
  }
  function unique(rows, key, id) {
    if (!Array.isArray(rows)) return null;
    var matches = rows.filter(function (r) { return r && r[key] === id; });
    return matches.length === 1 && listed(matches[0]) ? matches[0] : null;
  }
  // Count ALL matching keys before checking flags, including children of a
  // private parent. A duplicate can otherwise collide on the recipient's map.
  function hole(groups, id) {
    if (!Array.isArray(groups) || !slug(id)) return null;
    var count = 0, found = null;
    groups.forEach(function (parent) {
      if (!parent) return;
      var valid = listed(parent) && parent.kind === "complex" && slug(parent.spot_id);
      if (parent.spot_id === id) {
        count++;
        if (valid) found = parent;
      }
      if (!Array.isArray(parent.sub_holes)) return;
      parent.sub_holes.forEach(function (child) {
        if (!child || child.spot_id !== id) return;
        count++;
        if (valid && listed(child) && child.kind === "hole" && child.parent_complex_id === parent.spot_id &&
            unique(groups, "spot_id", parent.spot_id)) found = child;
      });
    });
    return count === 1 && found && label(found.name) ? found : null;
  }
  function namedHole(spec) {
    if (!listed(spec) || spec.kind !== "hole" || spec.is_marine === false ||
        (spec.water_type && spec.water_type !== "marine") || (spec.waterType && spec.waterType !== "marine") ||
        typeof spec.id !== "string" || !spec.id.startsWith("hole:")) return null;
    var api = window.SalishHotspots;
    return api && typeof api.list === "function" ? hole(api.list(), spec.id.slice(5)) : null;
  }
  function marine(spec) {
    try {
      var row = base && namedHole(spec);
      if (!row) return null;
      var url = new URL("map.html", base);
      url.searchParams.set("kind", "hole");
      url.searchParams.set("spot", row.spot_id);
      return { title: row.name, text: "Salish Tides · Planning only. Not for navigation.", url: url.href };
    } catch (err) { return null; }
  }

  // Coordinate copy is an explicit, separate action. Do not read the button's
  // attributes or use the map's pointer. Always copy the catalogue coordinates.
  function point(spec, lat, lon) {
    if (![lat, lon, spec.lat, spec.lon].every(Number.isFinite) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180 ||
        Math.abs(lat - spec.lat) > 1e-5 || Math.abs(lon - spec.lon) > 1e-5) return null;
    return { lat: lat, lon: lon };
  }
  function coordinates(spec) {
    try {
      if (!listed(spec) || typeof spec.id !== "string") return null;
      var row;
      if (spec.kind === "hole") {
        row = namedHole(spec);
      } else if (/^(lake|river)$/.test(spec.kind) && spec.id.startsWith("water:")) {
        var id = spec.id.slice(6);
        if (!slug(id) || !window.SalishWaters) return null;
        row = unique(window.SalishWaters.waters(), "id", id);
        if (!row || row.type !== spec.kind) return null;
      } else if (/^(launch|pier|beach)$/.test(spec.kind) && spec.id.startsWith(spec.kind + ":") &&
                 typeof spec.name === "string" && spec.name && window.fetchOnce) {
        // Same memoized resource as places.js. Resolve before enabling Copy,
        // never trigger an asynchronous clipboard write after a card switch.
        return window.fetchOnce("./data/places.geojson").then(function (fc) {
          if (!listed(spec) || !fc || !Array.isArray(fc.features)) return null;
          var hits = fc.features.filter(function (f) {
            return f && f.properties && f.properties.kind === spec.kind && f.properties.name === spec.name;
          });
          var match = hits[0];
          if (hits.length !== 1 || !listed(match) || !listed(match.properties) ||
              /\bprivate\b/i.test(match.properties.owner || "") ||
              !match.geometry || match.geometry.type !== "Point" || !Array.isArray(match.geometry.coordinates)) return null;
          return point(spec, match.geometry.coordinates[1], match.geometry.coordinates[0]);
        }).catch(function () { return null; });
      }
      return row ? point(spec, row.lat, row.lon) : null;
    } catch (err) { return null; }
  }

  function dockCatalog(hotspots, marineAreas, derbies) {
    var out = Object.create(null);
    if (!base) return out;
    var groups = hotspots && hotspots.spots;
    if (Array.isArray(groups)) groups.forEach(function (r) {
      if (!r || hole(groups, r.spot_id) !== r) return;
      var area = /^(?:[1-9]|1[0-3]|[28]-[12])$/.test(r.marine_area) ? "Marine Area " + r.marine_area :
        r.country === "CA" ? "Canadian water (DFO)" : "Public spot";
      var band = r.prime_depth_band_ft_mllw;
      var depth = Array.isArray(band) && band.length === 2 && band.every(Number.isFinite) ?
        band[0] + "–" + band[1] + " ft MLLW" : "Depth varies";
      out["spot:" + r.spot_id] = { category: "Fishing holes", group: "Fishing hole · " + area,
        title: r.name, summary: depth + ".", meta: area, relHref: "./spots/" + r.spot_id + "/" };
    });
    var areas = marineAreas && marineAreas.features;
    if (Array.isArray(areas)) {
      var props = areas.map(function (f) { return f && f.properties; });
      areas.forEach(function (f) {
        var p = f && f.properties;
        if (!listed(f) || !listed(p) || !label(p.name) || typeof p.area !== "string" ||
            !/^(?:[1-9]|1[0-3]|[28]-[12])$/.test(p.area) || unique(props, "area", p.area) !== p) return;
        out["ma:" + p.area] = { category: "Marine areas", group: "WDFW Marine Area",
          title: "Marine Area " + p.area + " · " + p.name, summary: "Public marine area guide and rules links.",
          meta: "MA " + p.area, relHref: "./areas/ma-" + p.area + "/" };
      });
    }
    if (Array.isArray(derbies)) derbies.forEach(function (r) {
      if (!listed(r) || !slug(r.id) || !label(r.name) || r.status === "past" || unique(derbies, "id", r.id) !== r) return;
      out["event:" + r.id] = { category: "Derbies", group: "Derby", title: r.name,
        summary: "Check dates and registration with the organizer.", meta: "Public event",
        relHref: "./events/" + r.id + "/" };
    });
    Object.keys(out).forEach(function (key) { Object.freeze(out[key]); });
    return Object.freeze(out);
  }

  window.SalishPublicShare = Object.freeze({ base: base, marine: marine, coordinates: coordinates, dockCatalog: dockCatalog });
})();
