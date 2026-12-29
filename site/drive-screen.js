// Offline WA planning filter. No location API, network, storage or tracking.
// Estimates reach an area, not a specific launch, parking lot or legal access.
// Assumes ordinary conditions, open bridges/passes, no ferries, traffic, stops
// or queues. An unsupported trip gets no estimate, never an air-distance ETA.
//
// Broad planning times in minutes between nearby road hubs. Reference checks:
// https://www.rome2rio.com/s/SeaTac/Bremerton (65 min)
// https://www.rome2rio.com/s/Seattle-Airport-SEA/Sequim (134 min)
// https://www.travelmath.com/driving-time/from/SEA/to/Chelan%2C%2BWA (191 min)
// https://www.rome2rio.com/s/Mount-Vernon-WA-USA/Oak-Harbor (42 min)
// Routes and bridge constraints: https://wsdot.wa.gov/travel/roads-bridges
// Link weights are rounded model assumptions, not live WSDOT travel times.
(function () {
  "use strict";
  // [hub latitude, longitude, coverage south, north, west, east, display name].
  // Separate catchments prevent jumping between opposing shores. Do not expand
  // across channels to improve counts. Gaps, ferry-only islands and backcountry
  // are deliberate. These are screening boxes, not routable road geometries.
  var areas = {
    sea: [47.45,-122.31,47.43,47.52,-122.39,-122.23,"SeaTac"],
    des: [47.4,-122.32,47.36,47.43,-122.355,-122.26,"Des Moines"],
    kent: [47.38,-122.24,47.31,47.44,-122.28,-122.13,"Kent"],
    federal: [47.32,-122.31,47.27,47.36,-122.405,-122.265,"Federal Way"],
    renton: [47.49,-122.21,47.44,47.535,-122.25,-122.115,"Renton"],
    seattle: [47.606,-122.333,47.52,47.68,-122.423,-122.27,"Seattle"],
    bellevue: [47.61,-122.20,47.537,47.693,-122.225,-122.125,"Bellevue"],
    issaquah: [47.545,-122.05,47.50,47.62,-122.12,-121.98,"Issaquah"],
    shore: [47.753,-122.32,47.68,47.82,-122.40,-122.25,"Shoreline"],
    edmonds: [47.811,-122.37,47.78,47.888,-122.408,-122.28,"Edmonds"],
    everett: [47.977,-122.20,47.89,48.025,-122.28,-122.10,"Everett"],
    mukilteo: [47.943,-122.30,47.88,47.96,-122.325,-122.255,"Mukilteo"],
    stevens: [48.014,-122.07,47.965,48.07,-122.10,-121.99,"Lake Stevens"],
    marysville: [48.055,-122.18,48.025,48.16,-122.225,-122.125,"Marysville"],
    vernon: [48.42,-122.335,48.33,48.525,-122.42,-122.235,"Mount Vernon"],
    anacortes: [48.51,-122.61,48.446,48.527,-122.68,-122.537,"Anacortes"],
    bellingham: [48.753,-122.48,48.684,48.84,-122.545,-122.365,"Bellingham"],
    oak: [48.29,-122.66,48.213,48.378,-122.755,-122.59,"Oak Harbor"],
    coupeville: [48.218,-122.685,48.11,48.218,-122.725,-122.63,"Coupeville"],
    freeland: [48.01,-122.535,47.983,48.11,-122.62,-122.51,"Freeland"],
    clinton: [47.98,-122.355,47.897,48.027,-122.476,-122.342,"Clinton"],
    tacoma: [47.25,-122.445,47.17,47.315,-122.535,-122.355,"Tacoma"],
    lakewood: [47.158,-122.515,47.095,47.17,-122.596,-122.41,"Lakewood"],
    olympia: [47.044,-122.9,46.963,47.086,-122.991,-122.76,"Olympia"],
    gig: [47.33,-122.59,47.286,47.396,-122.64,-122.548,"Gig Harbor"],
    orchard: [47.526,-122.64,47.435,47.552,-122.74,-122.561,"Port Orchard"],
    bremerton: [47.57,-122.64,47.553,47.629,-122.715,-122.592,"Bremerton"],
    silverdale: [47.65,-122.69,47.625,47.707,-122.758,-122.623,"Silverdale"],
    poulsbo: [47.737,-122.645,47.707,47.833,-122.669,-122.572,"Poulsbo"],
    kingston: [47.80,-122.50,47.747,47.867,-122.57,-122.466,"Kingston"],
    bainbridge: [47.63,-122.518,47.584,47.713,-122.568,-122.487,"Bainbridge Island"],
    townsend: [48.114,-122.76,48.029,48.15,-122.839,-122.743,"Port Townsend"],
    sequim: [48.079,-123.103,48.016,48.162,-123.236,-122.963,"Sequim"],
    angeles: [48.118,-123.43,48.06,48.155,-123.57,-123.328,"Port Angeles"],
    chelan: [47.842,-120.017,47.784,47.871,-120.09,-119.975,"Chelan"],
    wenatchee: [47.425,-120.32,47.362,47.487,-120.369,-120.30,"Wenatchee"],
    lakeWenatchee: [47.806,-120.723,47.76,47.826,-120.735,-120.67,"Lake Wenatchee east shore"],
    electric: [47.933,-119.036,47.91,47.955,-119.055,-119.01,"Electric City"]
  };
  var i5 = "I-5", east = "I-405", narrows = "SR 16 Tacoma Narrows",
      hood = "SR 104 Hood Canal Bridge", deception = "SR 20 Deception Pass",
      pass = "I-90 Snoqualmie + US 97 Blewett Pass";
  var links = [
    ["sea","des",12,"SR 99"],["sea","kent",15,"SR 516"],["kent","renton",15,"SR 167"],
    ["sea","federal",15,i5],["des","federal",12,i5],["federal","tacoma",12,i5],
    ["sea","renton",12,east],["renton","bellevue",13,east],["bellevue","issaquah",17,"I-90"],
    ["sea","seattle",20,i5],["seattle","bellevue",18,"I-90 Lake Washington"],
    ["seattle","shore",18,i5],["shore","edmonds",12,"SR 104"],["shore","everett",21,i5],
    ["edmonds","mukilteo",25,"SR 525"],["mukilteo","everett",14,"SR 526"],
    ["bellevue","everett",35,"I-405 + I-5"],["everett","stevens",18,"US 2"],
    ["everett","marysville",10,i5],["marysville","vernon",28,i5],["vernon","bellingham",35,i5],
    ["vernon","anacortes",32,"SR 20"],["vernon","oak",45,deception],["anacortes","oak",35,deception],
    ["oak","coupeville",15,"SR 20"],["coupeville","freeland",28,"SR 20 + SR 525"],
    ["freeland","clinton",23,"SR 525"],["tacoma","lakewood",14,i5],["lakewood","olympia",23,i5],
    ["tacoma","gig",18,narrows],["gig","orchard",24,"SR 16"],["gig","bremerton",27,"SR 16"],
    ["sea","bremerton",65,narrows],
    ["orchard","bremerton",18,"SR 16 + SR 3"],["bremerton","silverdale",14,"SR 3"],
    ["silverdale","poulsbo",14,"SR 3"],["poulsbo","kingston",17,"SR 104"],
    ["poulsbo","bainbridge",20,"SR 305 Agate Pass"],["poulsbo","townsend",52,hood],
    ["poulsbo","sequim",62,hood],["bremerton","sequim",80,hood],
    ["townsend","sequim",43,"WA 20 + US 101"],["sequim","angeles",25,"US 101"],
    ["issaquah","wenatchee",135,pass],["wenatchee","chelan",50,"US 97A"],
    ["sea","chelan",200,pass],["wenatchee","lakeWenatchee",65,"US 2 + SR 207"],
    ["everett","lakeWenatchee",125,"US 2 Stevens Pass"],
    ["chelan","electric",100,"US 97 + SR 174 + SR 155"]
  ];

  // Road corridors: https://app.leg.wa.gov/RCW/default.aspx?cite=47.17&full=true
  // Pullman to Clarkston via Idaho: https://historylink.org/File/9947
  // Spot checks for rounded planning weights, not navigation instructions:
  // https://www.travelmath.com/driving-time/from/Spokane%2C%2BWA/to/Moses%2BLake%2C%2BWA (98 min)
  // https://www.travelmath.com/driving-time/from/Spokane%2C%2BWA/to/Pullman%2C%2BWA (84 min)
  // https://www.rome2rio.com/s/Spokane/Grand-Coulee (116 min)
  // https://www.rome2rio.com/s/Hoquiam/Ocean-Shores (32 min)
  // https://www.travelmath.com/driving-time/from/Aberdeen%2C%2BWA/to/Westport%2C%2BWA (27 min)
  // https://www.travelmath.com/driving-time/from/Port%2BAngeles%2C%2BWA/to/Neah%2BBay%2C%2BWA (103 min)
  var townLinks = [
    // Cascade crossings and the Columbia Basin. No seasonal North Cascades shortcut.
    ["issaquah","North Bend",20,"I-90"],["North Bend","Cle Elum",60,"I-90 Snoqualmie Pass"],
    ["Cle Elum","wenatchee",80,"SR 970 + US 97 Blewett Pass + US 2"],
    ["Cle Elum","Ellensburg",30,"I-90"],["Ellensburg","Moses Lake",75,"I-90 Vantage Bridge"],
    ["Ellensburg","Yakima",45,"I-82 Manastash Ridge"],["Yakima","Richland",80,"I-82 + I-182"],
    ["Moses Lake","Ephrata",25,"SR 17 + SR 282"],["Ephrata","Quincy",25,"SR 28"],
    ["Quincy","wenatchee",40,"SR 28"],["Ephrata","Grand Coulee",65,"SR 17 + US 2 + SR 155"],
    ["Grand Coulee","electric",8,"SR 155"],["Grand Coulee","Bridgeport",45,"SR 174 + SR 17"],
    ["Bridgeport","Brewster",15,"SR 173"],["Brewster","chelan",35,"US 97"],
    ["Grand Coulee","Omak",65,"SR 155"],["Brewster","Omak",40,"US 97"],
    ["Omak","Oroville",50,"US 97"],["Omak","Twisp",55,"SR 20 Loup Loup Pass"],
    ["Twisp","Winthrop",15,"SR 20"],["Twisp","chelan",65,"SR 153 + US 97"],
    ["Twisp","Brewster",55,"SR 153 + US 97"],["Leavenworth","wenatchee",30,"US 2"],
    ["Leavenworth","lakeWenatchee",30,"US 2 + SR 207"],["Leavenworth","Monroe",100,"US 2 Stevens Pass"],
    // Inland Northwest and Tri-Cities.
    ["Spokane","Moses Lake",100,"I-90"],["Spokane","Cheney",25,"I-90 + SR 904"],
    ["Cheney","Moses Lake",95,"SR 904 + I-90"],["Spokane","Grand Coulee",115,"US 2 + SR 174"],
    ["Spokane","wenatchee",165,"US 2"],["Spokane","Pullman",85,"US 195 + SR 270"],
    ["Pullman","Clarkston",45,"US 195 + US 95 + US 12 via Lewiston, ID"],
    ["Clarkston","Walla Walla",115,"US 12"],["Walla Walla","Pasco",55,"US 12"],
    ["Pasco","Spokane",125,"US 395 + I-90"],["Pasco","Moses Lake",75,"US 395 + SR 17"],
    ["Pasco","Kennewick",15,"US 395 Blue Bridge"],["Pasco","Richland",20,"I-182"],
    ["Kennewick","Richland",20,"SR 240"],
    // Puget Sound. Langley stays on Whidbey. No Mukilteo ferry edge.
    ["Blaine","Ferndale",20,i5],["Ferndale","bellingham",15,i5],
    ["Burlington","vernon",10,i5],["Burlington","bellingham",30,i5],
    ["Langley","clinton",15,"Whidbey local roads"],["Langley","freeland",15,"Whidbey local roads"],
    ["Monroe","everett",25,"US 2"],["Monroe","Snohomish",15,"US 2"],
    ["Snohomish","everett",20,"US 2"],["Monroe","Woodinville",25,"SR 522"],
    ["Woodinville","Bothell",10,"SR 522"],["Kenmore","Bothell",10,"SR 522"],
    ["Bothell","everett",25,"I-405 + I-5"],["Bothell","Kirkland",15,east],
    ["Kirkland","bellevue",15,east],["Redmond","bellevue",15,"SR 520"],
    ["seattle","Kirkland",18,"SR 520 Lake Washington"],["seattle","Redmond",22,"SR 520 Lake Washington"],
    ["Redmond","Woodinville",15,"SR 202"],["Lynnwood","shore",12,i5],["Lynnwood","everett",18,i5],
    ["Burien","sea",10,"SR 518"],["Burien","seattle",20,"SR 509"],
    ["Auburn","kent",12,"SR 167"],["Auburn","Puyallup",20,"SR 167"],
    ["Puyallup","tacoma",20,"SR 167"],["Auburn","Enumclaw",30,"SR 164"],
    // South Sound, lower Columbia and the Gorge.
    ["Lacey","olympia",10,i5],["Lacey","lakewood",20,i5],
    ["olympia","Centralia",30,i5],["Centralia","Chehalis",10,i5],
    ["Chehalis","Kelso",45,i5],["Kelso","Longview",10,"SR 4"],
    ["Kelso","Ridgefield",35,i5],["Ridgefield","Vancouver",20,i5],
    ["Vancouver","Camas",20,"SR 14"],["Camas","Stevenson",45,"SR 14"],
    ["Stevenson","Yakima",165,"SR 14 + US 97 Satus Pass + I-82"],
    ["Stevenson","Kennewick",180,"SR 14 + I-82"],["Chehalis","Yakima",180,"US 12 White Pass"],
    // Olympic Peninsula and outer coast. Both shores of Grays Harbor via Aberdeen.
    ["olympia","Shelton",30,"US 101"],["Shelton","Belfair",35,"SR 3"],
    ["Belfair","bremerton",25,"SR 3"],["Shelton","Hoodsport",25,"US 101"],
    ["Belfair","Hoodsport",35,"SR 106 + US 101"],
    ["Hoodsport","sequim",95,"US 101"],["Hoodsport","townsend",90,"US 101 + SR 20"],
    ["olympia","Aberdeen",60,"US 101 + SR 8 + US 12"],["Aberdeen","Hoquiam",10,"US 101"],
    ["Hoquiam","Ocean Shores",35,"SR 109 + SR 115"],["Aberdeen","Westport",30,"SR 105"],
    ["Aberdeen","Ilwaco",95,"US 101"],["Ilwaco","Long Beach",10,"US 101 + SR 103"],
    ["Longview","Ilwaco",95,"SR 4 + US 101"],["Hoquiam","Forks",130,"US 101"],
    ["angeles","Forks",75,"US 101"],["angeles","Neah Bay",105,"US 101 + SR 112 + Makah roads"]
  ];
  // Match only the published Census point for a new origin. Never infer a
  // road from a name supplied by a visitor, or extend a box across water.
  var boxes = Object.keys(areas), centers = new Map(), names = new Map();
  boxes.forEach(function (id) { names.set(areas[id][6],id); });
  var linked = new Set(townLinks.flatMap(function (e) { return e.slice(0,2); }));
  (window.SalishTowns || []).forEach(function (town) {
    var name = town[0], lat = town[1], lon = town[2], id = names.get(name);
    if (!id && !linked.has(name)) return; // Vashon, Friday Harbor, Point Roberts
    if (!id) { id = name; areas[id] = [lat,lon]; }
    centers.set(lat + "," + lon,id);
  });

  // One lazy shortest-path search per origin hub. Never cache private points.
  var graph = new Map(), routes = new Map();
  Object.keys(areas).forEach(function (id) { graph.set(id,[]); });
  links.concat(townLinks).forEach(function (e) {
    var a = e[0], b = e[1];
    if (!graph.has(a) || !graph.has(b)) return; // towns.js may be unavailable offline
    graph.get(a).push([b,e[2],e[3]]);
    graph.get(b).push([a,e[2],e[3]]);
  });
  function routesFrom(origin) {
    if (routes.has(origin)) return routes.get(origin);
    var best = new Map([[origin,{minutes:0,roads:[]}]]), pending = new Set([origin]);
    while (pending.size) {
      var next = null;
      pending.forEach(function (id) {
        if (next === null || best.get(id).minutes < best.get(next).minutes) next = id;
      });
      pending.delete(next);
      var path = best.get(next);
      graph.get(next).forEach(function (edge) {
        var id = edge[0], minutes = path.minutes + edge[1];
        if (best.has(id) && best.get(id).minutes <= minutes) return;
        best.set(id,{minutes:minutes, roads:path.roads.concat(edge[2])});
        pending.add(id);
      });
    }
    routes.set(origin,best);
    return best;
  }

  // Only within a coverage box: approximate grid streets at 36 km/h.
  function local(p, q) {
    return (111 * Math.abs(p.lat - q.lat) + 75 * Math.abs(p.lon - q.lon)) / 0.6;
  }
  // Only these specific public water points in data/waters.json use a
  // nearby hub. Bogachiel and Sol Duc share a confluence at the same point.
  var waterHubs = new Map([
    ["48.03069,-120.34547","chelan"],["47.61146,-122.27167","seattle"],
    ["47.59474,-122.09766","issaquah"],["47.82267,-120.77777","lakeWenatchee"],
    ["47.8536,-119.17305","electric"],["46.95815,-123.83461","Aberdeen"],
    ["47.40676,-123.13793","Hoodsport"],["46.09789,-122.91122","Kelso"],
    ["47.83038,-122.04679","Monroe"],["47.83038,-122.04651","Monroe"],
    ["47.91396,-124.54188","Forks"],["47.93285,-124.44743","Forks"]
  ]);
  function hubName(id) { return areas[id][6] || id; }
  function locate(p) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return null;
    var key = p.lat + "," + p.lon, proxy = waterHubs.get(key), hub = proxy || centers.get(key);
    if (hub && graph.has(hub)) {
      var area = areas[hub];
      return {id:hub, point:{lat:area[0],lon:area[1]}, minutes:0, proxy:proxy && hubName(hub)+" area only"};
    }
    var best = null;
    boxes.forEach(function (id) {
      var a = areas[id];
      if (p.lat < a[2] || p.lat > a[3] || p.lon < a[4] || p.lon > a[5]) return;
      var minutes = local(p,{lat:a[0],lon:a[1]});
      if (!best || minutes < best.minutes) best = {id:id,point:p,minutes:minutes};
    });
    return best;
  }
  function estimate(from, to) {
    var a = locate(from), b = locate(to);
    if (!a || !b) return null;
    var same = a.id === b.id;
    var trip = same ? null : routesFrom(a.id).get(b.id);
    if (!same && !trip) return null;
    var minutes = same ? local(a.point,b.point) : a.minutes + trip.minutes + b.minutes;
    var roads = same ? [hubName(a.id)+" local roads"] : trip.roads;
    var via = roads.filter(function (r) { return /Narrows|Pass|Bridge|Washington|Lewiston/.test(r); });
    if (!via.length) via = roads;
    if (a.proxy || b.proxy) via = via.concat([a.proxy,b.proxy].filter(Boolean));
    return {minutes:Math.max(5,Math.ceil(minutes/5)*5),via:Array.from(new Set(via)).join(" · ")};
  }
  window.SalishDrive = {estimate:estimate};
})();
