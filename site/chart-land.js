// A local first paint for the Chart. USGS relief is decorative land shading.
// OpenMapTiles owns shorelines, labels and access roads. NOAA owns depths.
(function () {
  "use strict";
  var plates = {
    wa: [-125.7, 49.25, -116.5, 45.35321893848],
    sound: [-124.85, 49.1, -120.35, 46.45475464117]
  };
  var theme, coastReady = false, shown = false, fallbackTimer;
  function asset(id, mode) { return "./assets/relief/" + id + "-" + mode + ".webp"; }
  function water(light) { return light ? "#91B8BF" : "#0D2833"; }
  function wash(light) {
    return ["match", ["get", "class"],
      "wood", light ? "#438264" : "#0B3826",
      "grass", light ? "#A8BC7A" : "#527349",
      "farmland", light ? "#DEB675" : "#8C693B",
      "ice", light ? "#F9F8E9" : "#BCD3CA",
      "sand", light ? "#E5BE85" : "#96784D",
      "wetland", light ? "#6D9D8B" : "#376954",
      "rgba(0,0,0,0)"];
  }
  function attach(style, mode) {
    var l = mode === "light";
    theme = mode;
    var layers = [];
    Object.keys(plates).forEach(function (id) {
      var box = plates[id], key = "relief-" + id;
      style.sources[key] = { type: "image", url: asset(id, mode),
        coordinates: [[box[0],box[1]],[box[2],box[1]],[box[2],box[3]],[box[0],box[3]]] };
      layers.push({ id: key, type: "raster", source: key, maxzoom: 13,
        paint: {"raster-fade-duration": 0, "raster-opacity": ["interpolate",["linear"],["zoom"], 9,1, 10.5,.75, 12,.16, 13,0]} });
    });
    layers.push({ id:"st-landcover",type:"fill",source:"openmaptiles","source-layer":"landcover",minzoom:7,
      paint: {"fill-color": wash(l), "fill-opacity":["interpolate",["linear"],["zoom"],7,.16,10,.32,13,.55]} });
    style.layers.splice.apply(style.layers, [1,0].concat(layers));
    style.layers.find(function(s) {return s.id==="park";}).paint["fill-opacity"]=.36;
    return style;
  }
  function palette(map, mode) {
    var l = mode === "light";
    if (mode !== theme) {
      Object.keys(plates).forEach(function (id) {
        var src=map.getSource("relief-"+id);
        if (src && src.updateImage) src.updateImage({url:asset(id,mode)});
      });
      theme = mode;
    }
    if (map.getLayer("st-landcover")) map.setPaintProperty("st-landcover","fill-color",wash(l));
    if (map.getLayer("st-coast-preview")) map.setPaintProperty("st-coast-preview","fill-color",water(l));
  }
  // If the detailed online base is slow, the simplified WDFW marine areas
  // locate the Sound at overview scale. Remove them when the base arrives.
  // No implied water depths or legal boundaries, no guessed inland shores.
  function coast(map) {
    if (coastReady || shown || !map.getLayer("water") || !map.addSource) return;
    shown = true;
    map.addSource("st-coast-preview",{type:"geojson",data:"./data/marine_areas.geojson",
      attribution:"Overview: WDFW marine areas", maxzoom:9, tolerance:.6});
    map.addLayer({id:"st-coast-preview",type:"fill",source:"st-coast-preview",maxzoom:12,
      paint:{"fill-color":water(theme==="light"),"fill-antialias":false}}, "water");
  }
  function ready(map) {
    if (coastReady) return;
    coastReady=true;
    clearTimeout(fallbackTimer);
    if (shown) {
      if (map.getLayer("st-coast-preview")) map.removeLayer("st-coast-preview");
      if (map.getSource("st-coast-preview")) map.removeSource("st-coast-preview");
    }
  }
  function start(map) {
    fallbackTimer = setTimeout(function () { coast(map); }, 400);
  }
  window.SalishLand = {attach:attach, start:start, ready:ready, palette:palette};
}());
