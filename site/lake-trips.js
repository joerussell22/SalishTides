// Lake trips. Public reference points only. No visitor coordinates or route requests.
(function (root) {
  "use strict";
  const parks = "https://parks.wa.gov/";
  const wdfw = "https://wdfw.wa.gov/";
  const access = wdfw + "places-to-go/water-access-sites/";
  // Reservoir centre and park entrance from lake_recon/potholes-reservoir.json.
  // WDFW access site references from shore/wdfw_water_access_points.json (2026-12-25).
  const lakes = [{
    id: "potholes-reservoir", name: "Potholes Reservoir", county: "Grant",
    lat: 46.996189, lon: -119.298678, zoom: 11, min: 7, anchor: "right", role: "Lake reference",
    pin: { water: "fresh", access: null, reference: true },
    source: wdfw + "fishing/locations/lowland-lakes/potholes-reservoir",
    fish: "Look for walleye, smallmouth and largemouth bass. Medicare Beach is a shore option for rainbow trout.",
    level: "https://www.usbr.gov/pn/hydromet/daily_grapha.html?list=pot%20fb",
    levelNote: "Irrigation can lower the reservoir. Check the reading date and confirm ramp conditions before towing a boat.",
    park: "potholes-state-park",
    places: [{
      id: "potholes-state-park", name: "Potholes State Park", role: "Park entrance",
      lat: 46.97079, lon: -119.3486, zoom: 13, min: 10, icon: "tent",
      pin: { water: "fresh", access: null, reference: true },
      source: parks + "find-parks/state-parks/potholes-state-park",
      summary: "State park · camping and boat launch",
      note: "Enter at 6762 Highway 262 East, Othello. Follow the park map to the launch or your assigned site. Check parking passes and launch fees.",
      map: parks + "sites/default/files/2025-05/Potholes%20Map%20-%20Full%20Color.pdf",
      winter: "Winter 2026–27 · Bring water. The park reports a seasonal campground water shutoff and a winter supply near the office. November–February campsites are first come, first served. December–February cabins are weekends only, with a two-night minimum."
    }, {
      id: "glen-williams", name: "Glen Williams", role: "WDFW access site",
      lat: 46.982924, lon: -119.255716, zoom: 13, min: 11.8, icon: "boat",
      pin: { water: "fresh", access: ["boat"], reference: false },
      source: access + "glen-williams-1733", summary: "Boat · concrete ramp",
      note: "WDFW lists a concrete ramp, parking and restrooms. Check the ramp and loading arrangements before departure."
    }, {
      id: "medicare-beach", name: "Medicare Beach", role: "WDFW access site",
      lat: 46.990343, lon: -119.267023, zoom: 13, min: 11.8, icon: "shore", anchor: "right",
      pin: { water: "fresh", access: ["shore"], reference: false },
      source: access + "medicare-beach-1734", summary: "Shore · hand launch",
      note: "WDFW lists a hand launch and parking. There is no trailer ramp or restroom listed. Check shoreline access before walking in."
    }, {
      id: "crab-creek-potholes", name: "Crab Creek", role: "WDFW access site",
      lat: 47.066254, lon: -119.359362, zoom: 13, min: 10, icon: "boat",
      pin: { water: "fresh", access: ["boat"], reference: false },
      source: access + "crab-creek-1589", summary: "Boat · unimproved ramp",
      note: "Low water can make this primitive launch unusable, especially in summer and fall. WDFW lists parking and no restrooms."
    }]
  }];
  const catalog = new Map();
  for (const lake of lakes) {
    for (const point of [lake].concat(lake.places)) {
      catalog.set(point.id, {lake, point: Object.freeze({
        id:point.id, name:point.name, lat:point.lat, lon:point.lon,
        lake:lake.id, kind:"water", water_type:"lake", is_marine:false,
        role:point.role, source_url:point.source
      }), record:point});
    }
  }
  const find = id => catalog.get(id)?.point || null;
  const points = () => Array.from(catalog.values(), row => row.point);
  const esc = value => String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[ch]));
  function link(url, title) {
    return '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + ' <span aria-hidden="true">↗</span></a>';
  }
  function jump(p, label) {
    return '<button type="button" class="lt-choice" data-lt-point="' + esc(p.id) + '"><span><strong>' + esc(p.name) +
      '</strong><small>' + esc(label) + '</small></span><span aria-hidden="true">→</span></button>';
  }
  // Shared with the public profiles. Entries are escaped by the discovery builder.
  function camping(id, expanded) {
    const byLake = root.SalishCampData;
    if (!byLake || !Object.prototype.hasOwnProperty.call(byLake, id)) return "";
    return '<details class="rb-slot lake-camp"' + (expanded ? ' open' : '') +
      '><summary>Nearby camping</summary>' + byLake[id].html + '</details>';
  }
  function stay(lake, selected) {
    const park = lake.places.find(p => p.id === lake.park);
    if (!park) return camping(lake.id);
    return '<section>' + (camping(lake.id, true) || link(park.source,park.name)) +
      '<p>Use designated campsites. Search for ' + esc(park.name) + ' in Washington State Parks reservations.</p>' +
      '<div class="lt-links">' + link(park.map, "Park map (PDF)") + '</div>' +
      '<details' + (selected === park ? ' open' : '') + '><summary>Winter facilities and limits</summary><p>' + esc(park.winter) + '</p><div class="lt-links">' +
      link(parks + "find-activities/winter-schedule", "Winter schedule") + link(parks + "about/news-announcements/alerts", "Park alerts") + '</div></details></section>';
  }
  function render(row) {
    const lake = row.lake, p = row.record, main = p === lake;
    const park = p.id === lake.park;
    const role = main ? "Reservoir center" : p.role;
    let content = '<section class="lt-trip" aria-label="' + esc(p.name) + ' trip details"><button type="button" class="x" aria-label="Close card">×</button>' +
      '<div class="lt-label">' + esc(lake.county) + ' County · Freshwater</div><h2>' + esc(p.name) + '</h2>' +
      '<p class="lt-point">' + esc(role) + ' · ' + p.lat.toFixed(6) + ', ' + p.lon.toFixed(6) + '</p>' +
      '<p>' + esc(main ? lake.fish : p.note) + '</p>';
    if (main) content += '<details><summary>Try yellow perch</summary><p>Where bait is legal, lower a small baited jig near the bottom. Work upward. If you miss the school, change spots. Perch often move deeper in winter.</p>' +
      link(wdfw + "species-habitats/species/perca-flavescens", "WDFW perch techniques") + '</details>';
    if (!main) {
      content += '<p class="lt-muted">This reference point does not identify a specific ramp, campsite or parking space.</p>' +
        link(p.source, park ? "Park information and fees" : "WDFW site conditions") +
        jump(lake, "Return to lake overview");
    }
    if (main || !park) {
      content += '<section><h3>' + (main ? "Shore, boat and camping" : "Other access options") + '</h3>' +
        lake.places.filter(place => place !== p).map(place => jump(place, place.summary)).join("") + '</section>';
    }
    if (park) content += stay(lake, p);
    content += '<section><h3>Before you go</h3><p>' + esc(lake.levelNote) + '</p>' +
      '<div class="lt-links">' + link(lake.level, "USBR lake level") + link(wdfw + "fishing/regulations", "WDFW rules") + link(wdfw + "fishing/regulations/emergency-rules", "Emergency changes") + '</div>' +
      '<p class="lt-muted">Access, fishing rules and campsite availability can change. Check for closures on your trip date.</p></section>';
    if (!park) content += stay(lake, p);
    return content + '<section class="lt-sources"><h3>Sources</h3>' +
      link(lake.source, "WDFW lake profile") + '<p>Site references from Washington State Parks and WDFW · December 2026. Planning only.</p></section></section>';
  }

  let active = null;
  function filterState() {
    return root.SalishModes?.get?.() || root.SalishIntent?.read?.().plan || { activity: "all" };
  }
  function pinStatus(record) {
    const pred = root.SalishMapIntent?.pinEligibility;
    if (typeof pred === "function") return pred(record.pin, filterState());
    return { visible: true, match: record.pin?.reference ? "reference" : "access" };
  }
  function placeCtxFor(record) {
    return {
      kind: "area",
      id: record.id,
      area: record.id,
      water: "fresh",
      access: Array.isArray(record.pin?.access) && record.pin.access.length ? record.pin.access.slice() : ["boat", "shore"],
      reference: !!(record.pin && record.pin.reference),
      forceWater: true
    };
  }
  function open(id, opts) {
    const row = catalog.get(id);
    if (!row || !active) return false;
    const {map, show} = active, p = row.point;
    const placeCtx = placeCtxFor(row.record);
    root.SalishIntent?.select?.({ kind: "water", id: row.record.id });
    if (!(opts && opts.fromPop)) {
      if (root.SalishModes?.syncPlace) root.SalishModes.syncPlace(placeCtx);
      else root.__stPendingPlaceCtx = placeCtx;
    } else if (root.SalishIntent?.syncPlace) {
      root.SalishIntent.syncPlace(placeCtx);
    }
    if (!opts?.preserveCamera) map.jumpTo({center:[p.lon,p.lat], zoom:row.record.zoom});
    root.dispatchEvent(new CustomEvent("salish:lake-trip",{detail:p}));
    show(render(row), p, { placeCtx, fromPop: !!(opts && opts.fromPop) });
    return true;
  }
  function select(event) {
    const button = event.target.closest?.(".lt-trip [data-lt-point]");
    if (button && catalog.has(button.dataset.ltPoint)) {
      event.preventDefault();
      event.stopPropagation();
      open(button.dataset.ltPoint);
    }
  }
  const icons = {
    water:"M3 8q3-3 6 0t6 0t6 0M3 13q3-3 6 0t6 0t6 0M3 18q3-3 6 0t6 0t6 0",
    tent:"M3 20 14 3M21 20 10 3M3 20h18M9 20l3-6 3 6",
    boat:"M3 12h18l-4 6H7zM8 12V7h6l3 5M3 21h18",
    shore:"M3 17q3-3 6 0t6 0t6 0M5 12a7 7 0 0 1 14 0M3 12h18"
  };
  function mount(map, show) {
    if (!map || typeof show !== "function" || !root.maplibregl?.Marker) return false;
    if (active?.map === map) { active.show = show; return true; }
    if (active) active.cleanup();
    const markers = [];
    function update() {
      const zoom = map.getZoom(), bounds = map.getBounds?.();
      for (const {button,record} of markers) {
        const elig = pinStatus(record);
        if (button.dataset) button.dataset.pinMatch = elig.match;
        button.hidden = !elig.visible || zoom < record.min || !!(bounds && !bounds.contains([record.lon, record.lat]));
      }
    }
    function cleanup() {
      map.off("moveend", update);
      map.off("remove", cleanup);
      document.removeEventListener("click", select);
      root.removeEventListener?.("salish:activity", update);
      markers.forEach(item => item.marker.remove());
      active = null;
    }
    active = {map, show, cleanup};
    for (const {record} of catalog.values()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lt-pin";
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[record.icon || "water"] + '"/></svg><span>' + esc(record.name) + '</span>';
      button.addEventListener("click", event => { event.stopPropagation(); open(record.id); });
      const marker = new root.maplibregl.Marker({element:button,anchor:record.anchor || "left"})
        .setLngLat([record.lon,record.lat]).addTo(map);
      // Restore unique accessible name after MapLibre's Marker.addTo() sets "Map marker".
      button.setAttribute("aria-label", record.name + " · " + (record.summary || record.role));
      markers.push({button,record,marker});
    }
    map.on("moveend", update);
    map.on("remove", cleanup);
    document.addEventListener("click", select);
    root.addEventListener?.("salish:activity", update);
    update();
    return true;
  }
  root.SalishLakeTrips = Object.freeze({mount, open, find, points, camping});
})(window);
