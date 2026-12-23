// SalishTides places: salt-water boat launches, fishing piers and public
// beaches in Marine Areas 9-13, from ./data/places.geojson (built by
// scripts/build_places.py from WA Ecology's Coastal Atlas public access
// inventory and WDFW Water Access Sites). Each kind is its own clustered
// source so the Layers checkboxes (data-place="launch|pier|beach") can show
// or hide it. Tapping a place opens the shared spot card from app.js.
(function () {
  "use strict";
  var KINDS = {
    launch: { label: "Launches", chip: "LAUNCH", color: "#F2994A", noun: "Boat launch", on: true },
    pier: { label: "Piers", chip: "PIER", color: "#B98CF0", noun: "Fishing pier", on: false },
    beach: { label: "Beaches", chip: "BEACH", color: "#F2D16B", noun: "Public beach", on: false }
  };
  var AREA = { "9": "Admiralty Inlet", "10": "Seattle–Bremerton", "11": "Tacoma–Vashon", "12": "Hood Canal", "13": "South Puget Sound" };
  var ECY_PAGE = "https://apps.ecology.wa.gov/coastalatlas/tools/PublicAccess.aspx";
  var WDFW_PAGE = "https://wdfw.wa.gov/places-to-go/water-access-sites";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }

  // Card styling lives here so app.css stays untouched by this feature.
  var css = document.createElement("style");
  css.textContent = [
    ".chip.launch{background:#F2994A}.chip.pier{background:#B98CF0}.chip.beach{background:#F2D16B}",
    ".pl-facts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0 10px}",
    ".pl-fact{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08)}",
    ".pl-fact svg{flex:none;width:22px;height:22px}",
    ".pl-fact span{display:flex;flex-direction:column;font-size:12px;color:var(--muted);line-height:1.25}",
    ".pl-fact b{color:var(--text);font-size:14px;font-weight:650}",
    ".pl-fact.unk b{color:var(--muted);font-weight:500}",
    ".pl-links{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 4px}",
    ".pl-links a{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:var(--text);font-weight:600;font-size:14px;text-decoration:none}",
    ".pl-links a.go{background:var(--teal);border-color:var(--teal);color:#0F141A}",
    ".hero .pin.pl{border-radius:50% 50% 50% 0;transform:rotate(-45deg);width:22px;height:22px;margin:-18px 0 0 -11px}"
  ].join("\n");
  document.head.appendChild(css);

  // Tighter satellite picture than the current-station card: about 2.4 x 1.2 km.
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var k = 1 / Math.cos(lat * Math.PI / 180), hw = 1200 * k, hh = 600 * k;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }
  function hero(lat, lon, kind, title) {
    var k = KINDS[kind];
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin pl" aria-hidden="true" style="background:' + k.color + '"></span>' +
      '<div class="title"><span class="chip ' + kind + '">' + k.chip + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  var ICON = {
    lanes: '<path d="M3 19 21 9v10Z" fill="none" stroke="#F2994A" stroke-width="2" stroke-linejoin="round"/><path d="M12 14v5M16.5 11.5V19" stroke="#F2994A" stroke-width="2"/>',
    fee: '<rect x="3" y="6" width="18" height="12" rx="3" fill="none" stroke="#9FD3C7" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#9FD3C7"/>',
    parking: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="#4FA3E0" stroke-width="2"/><path d="M9.5 17V7h3.5a3 3 0 0 1 0 6H9.5" fill="none" stroke="#4FA3E0" stroke-width="2"/>',
    restrooms: '<circle cx="8" cy="5" r="2" fill="#AEB9C5"/><circle cx="16" cy="5" r="2" fill="#AEB9C5"/><path d="M6 9h4v12H6zM13 21l1.2-12h3.6L19 21z" fill="#AEB9C5"/>',
    ada: '<circle cx="12" cy="4" r="2" fill="#5FB3A3"/><path d="M12 7v6h5l2 6M9 10a6 6 0 1 0 7 8" fill="none" stroke="#5FB3A3" stroke-width="2" stroke-linecap="round"/>',
    owner: '<path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6" fill="none" stroke="#E8EDF2" stroke-width="2" stroke-linejoin="round"/>'
  };
  function fact(icon, label, value) {
    var known = value != null && value !== "";
    return '<div class="pl-fact' + (known ? "" : " unk") + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[icon] + "</svg><span>" +
      esc(label) + "<b>" + esc(known ? value : "Not listed") + "</b></span></div>";
  }

  function placeCard(p, lng, lat) {
    var k = KINDS[p.kind];
    var big = k.noun + (p.ramp_lanes ? " · " + p.ramp_lanes + (p.ramp_lanes === "1" ? " ramp" : " ramps") : "");
    var sub = [p.marine_area ? "Marine Area " + p.marine_area + (AREA[p.marine_area] ? ", " + AREA[p.marine_area] : "") : "", p.owner || ""].filter(Boolean).join(" · ");
    var facts = (p.kind === "launch" ? fact("lanes", "Ramps", p.ramp_lanes) : fact("owner", "Run by", p.owner)) +
      fact("fee", "Fee", p.fee) + fact("parking", "Parking", p.parking) + fact("restrooms", "Restrooms", p.restrooms) +
      (p.kind === "launch" ? fact("owner", "Run by", p.owner) : "") + fact("ada", "Accessible", p.ada);
    var src = safeURL(p.source_url), info = safeURL(p.info_url);
    var wdfw = /wdfw\.wa\.gov/.test(src);
    var links = '<a class="go" href="https://www.google.com/maps/dir/?api=1&destination=' + lat.toFixed(6) + "," + lng.toFixed(6) + '" target="_blank" rel="noopener">Directions</a>' +
      (info ? '<a href="' + esc(info) + '" target="_blank" rel="noopener">More info</a>' : "") +
      '<a href="' + (wdfw ? WDFW_PAGE : ECY_PAGE) + '" target="_blank" rel="noopener">' + (wdfw ? "WDFW access sites" : "Ecology beach finder") + "</a>";
    return hero(lat, lng, p.kind, p.name) +
      '<div class="body"><div class="big">' + esc(big) + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") +
      '<div class="pl-facts">' + facts + "</div>" + '<div class="pl-links">' + links + "</div>" +
      '<p class="src">' + (wdfw ? "WDFW Water Access Sites" : "Washington State Department of Ecology, Coastal Atlas public access inventory") +
      (p.as_of ? ", read " + esc(p.as_of) : "") + ". Check posted rules and hours on site. Picture: USGS imagery." +
      (src ? ' <a href="' + esc(src) + '" target="_blank" rel="noopener">Source record</a>' : "") + "</p></div>";
  }

  // Map icons drawn on a canvas (no sprite files to fetch).
  function drawIcon(kind) {
    var r = 2, s = 30 * r, c = document.createElement("canvas");
    c.width = c.height = s;
    var g = c.getContext("2d");
    g.fillStyle = KINDS[kind].color;
    g.strokeStyle = "#fff";
    g.lineWidth = 2.5 * r;
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2 * r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.strokeStyle = "#0F141A"; g.fillStyle = "#0F141A"; g.lineWidth = 2.2 * r; g.lineCap = "round"; g.lineJoin = "round";
    g.save(); g.translate(s / 2, s / 2); g.scale(r, r);
    g.beginPath();
    if (kind === "launch") { // boat on a ramp
      g.moveTo(-8, 1); g.lineTo(8, 1); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill();
      g.moveTo(0, 1); g.lineTo(0, -7); g.lineTo(5, -1); g.closePath(); g.fill();
    } else if (kind === "pier") { // deck on pilings over a wave
      g.moveTo(-8, -3); g.lineTo(8, -3); g.moveTo(-5, -3); g.lineTo(-5, 3); g.moveTo(0, -3); g.lineTo(0, 3); g.moveTo(5, -3); g.lineTo(5, 3); g.stroke();
      g.beginPath(); g.moveTo(-8, 6.5); g.quadraticCurveTo(-4, 4, 0, 6.5); g.quadraticCurveTo(4, 9, 8, 6.5); g.stroke();
    } else { // beach umbrella over sand
      g.moveTo(-7, -1); g.quadraticCurveTo(0, -11, 7, -1); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(0, -1); g.lineTo(0, 6); g.moveTo(-8, 6.5); g.lineTo(8, 6.5); g.stroke();
    }
    g.restore();
    return { width: s, height: s, data: g.getImageData(0, 0, s, s).data };
  }

  var tapLayers = window.SalishTapLayers = window.SalishTapLayers || [];

  function setup(map, openCard) {
    if (map.getSource("pl-launch")) return;
    fetch("./data/places.geojson", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (fc) {
        Object.keys(KINDS).forEach(function (kind) { addKind(map, openCard, kind, fc); });
      })
      .catch(function () {});
  }

  function addKind(map, openCard, kind, fc) {
    var k = KINDS[kind], id = "pl-" + kind;
    var box = document.querySelector('input[data-place="' + kind + '"]');
    var vis = (box ? box.checked : k.on) ? "visible" : "none";
    map.addImage(id + "-icon", drawIcon(kind), { pixelRatio: 2 });
    map.addSource(id, {
      type: "geojson", cluster: true, clusterRadius: 40, clusterMaxZoom: 10,
      data: { type: "FeatureCollection", features: fc.features.filter(function (f) { return f.properties.kind === kind; }) },
      attribution: "Places: WA Dept. of Ecology Coastal Atlas, WDFW"
    });
    map.addLayer({ id: id + "-cl", type: "circle", source: id, filter: ["has", "point_count"], layout: { visibility: vis },
      paint: { "circle-color": k.color, "circle-opacity": 0.92, "circle-stroke-color": "#fff", "circle-stroke-width": 2,
        "circle-radius": ["step", ["get", "point_count"], 17, 10, 21, 40, 25] } });
    map.addLayer({ id: id + "-cn", type: "symbol", source: id, filter: ["has", "point_count"],
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true },
      paint: { "text-color": "#0F141A" } });
    // Invisible 20 px-radius circle under each icon: a 40 px touch target.
    map.addLayer({ id: id + "-hit", type: "circle", source: id, filter: ["!", ["has", "point_count"]], layout: { visibility: vis },
      paint: { "circle-radius": 20, "circle-color": "#000", "circle-opacity": 0.01 } });
    map.addLayer({ id: id + "-pt", type: "symbol", source: id, filter: ["!", ["has", "point_count"]],
      layout: { visibility: vis, "icon-image": id + "-icon", "icon-size": 1, "icon-allow-overlap": true, "icon-ignore-placement": true } });
    tapLayers.push(id + "-cl", id + "-hit");

    map.on("click", id + "-hit", function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      var c = f.geometry.coordinates;
      openCard(placeCard(f.properties, c[0], c[1]), c);
    });
    map.on("click", id + "-cl", function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      var src = map.getSource(id), c = f.geometry.coordinates;
      Promise.resolve(src.getClusterExpansionZoom(f.properties.cluster_id)).then(function (z) {
        map.easeTo({ center: c, zoom: Math.min(z + 0.3, 16), duration: 600 });
      }).catch(function () {});
    });
    [id + "-hit", id + "-cl"].forEach(function (l) {
      map.on("mouseenter", l, function () { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", l, function () { map.getCanvas().style.cursor = ""; });
    });
    if (box) box.addEventListener("change", function () {
      ["-cl", "-cn", "-hit", "-pt"].forEach(function (s) { map.setLayoutProperty(id + s, "visibility", box.checked ? "visible" : "none"); });
    });
  }

  function start() {
    if (window.SalishMap && window.SalishOpenCard) setup(window.SalishMap, window.SalishOpenCard);
  }
  if (window.SalishReady) start();
  else window.addEventListener("salish:ready", start);
})();
