// WDFW water-center references, checked 2026-12-26 (profile, not survey or live status).
// No run timing, depth, exact shore permission, or current fishery status inferred.
// Keep separate from the run calendar: each row is attributable to its own WDFW lake profile.
(function () {
  "use strict";
  var BASE = "https://wdfw.wa.gov/fishing/locations/lowland-lakes/";
  var DOH = "https://doh.wa.gov/community-and-environment/food/fish/advisories";
  var LICENSE = "https://wdfw.wa.gov/licenses/fishing";
  var ROWS = [
    ["moses-lake","Moses Lake","Grant","Eastern",[-119.359089,47.184562],"Black crappie|Bluegill|Channel catfish|Common carp|Lake whitefish|Largemouth bass|Smallmouth bass|Walleye|Yellow perch","WDFW identifies Alder Street Fill and several shore-fishing access sites. Check site conditions."],
    ["liberty-lake","Liberty Lake","Spokane","Eastern",[-117.07807,47.645159],"Black crappie|Bluegill|Brook trout|Brown bullhead|Brown trout|Channel catfish|Largemouth bass|Pumpkinseed sunfish|Rainbow trout|Smallmouth bass|Walleye|Yellow perch","Agency references: north-end WDFW access and southeast county park. Much of the shore borders private homes."],
    ["angle-lake","Angle Lake","King","Western",[-122.286785,47.427512],"Black crappie|Kokanee|Largemouth bass|Rainbow trout|Rock bass|Yellow perch","Angle Lake Park is the agency's shore-access reference. Check posted park and pier status.","SeaTac"],
    ["lake-dolloff","Lake Dolloff","King","Western",[-122.286404,47.325218],"Black crappie|Bluegill|Brown bullhead|Coastal cutthroat trout (resident)|Largemouth bass|Rainbow trout|Rock bass|Smallmouth bass|Yellow perch","WDFW identifies its own access site for shore fishing. Do not assume other shoreline access."],
    ["i-82-pond-6","I-82 Pond 6 (Buena Pond)","Yakima","Eastern",[-120.321726,46.420253],"Black crappie|Channel catfish|Common carp|Largemouth bass|Pumpkinseed sunfish|Rainbow trout|Yellow perch","WDFW references the Buena Loop Road area and parking by the pond. Seasonal access closures are possible."],
    ["banks-lake","Banks Lake","Grant / Douglas","Eastern",[-119.171805,47.85385],"Black crappie|Bluegill|Burbot|Channel catfish|Common carp|Kokanee|Lake whitefish|Largemouth bass|Rainbow trout|Smallmouth bass|Walleye|Yellow perch","WDFW lists shore-fishing locations on the east shore and access sites including Barker Canyon. Verify conditions."],
    ["green-lake-king","Green Lake (King County)","King","Western",[-122.338465,47.678114],"Brown bullhead|Brown trout|Channel catfish|Common carp|Largemouth bass|Pumpkinseed sunfish|Rainbow trout|Rock bass","WDFW references Seattle's Green Lake Park and fishing docks; confirm current access at the park.","Seattle"],
    ["franklin-roosevelt-lake","Lake Roosevelt","Stevens / Ferry / Lincoln / Okanogan / Grant","Eastern",[-118.172461,47.901889],"Black crappie|Bluegill|Brook trout|Brown bullhead|Brown trout|Burbot|Chinook salmon|Kokanee|Lake whitefish|Largemouth bass|Mountain whitefish|Pumpkinseed sunfish|Rainbow trout|Smallmouth bass|Tiger trout|Walleye|White sturgeon|Yellow perch","Agency references include National Park Service recreation areas. Water-level changes affect access. Verify sturgeon targeting and retention rules separately; check the fish-consumption advisory.","Franklin Roosevelt Lake","WDFW describes cooperative net-pen stocking of triploid rainbow trout. This is a program reference, not a current stocking report."]
  ];
  var ALIASES = {
    "Black crappie": "crappie panfish robaleta negra",
    "Bluegill": "panfish mojarra agalla azul",
    "Channel catfish": "catfish bagre de canal",
    "Largemouth bass": "largemouth bass lobina boca grande",
    "Smallmouth bass": "smallmouth bass lobina boca pequena",
    "Pumpkinseed sunfish": "sunfish panfish mojarra",
    "Yellow perch": "perch panfish perca amarilla"
  };
  function normalize(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }
  var profiles = ROWS.map(function (r) {
    var fish = r[5].split("|");
    return { id: r[0], name: r[1], county: r[2], region: r[3] + " Washington", coords: r[4],
      fish: fish, shore: r[6], locality: r[7] || "", url: BASE + r[0], checked: "2026-12-26",
      note: r[8] || "" };
  });

  // A place can contain a fish modifier, or even a species name. Bind the modifier
  // to the fish first, unless it belongs to a named water ("Green Lake trout").
  var modifiers = new Set(("black blue brown gold golden gray green pink red silver white yellow " +
    "sea lake mountain coastal channel king rock brook rainbow tiger common bull northern " +
    "cutthroat largemouth smallmouth pumpkinseed resident triploid").split(" "));
  var groups = "bass bullhead carp catfish crappie perch salmon sturgeon sunfish trout whitefish muskie".split(" ");
  function hasPrefix(list, t) {
    return list.some(function (word) { return word.indexOf(t) === 0; });
  }
  // Each species string describes ONE documented listing. Generic Trout or Bass
  // never expands into a more specific species without evidence in the row.
  function matchesWater(q, names, places, species) {
    var query = normalize(q);
    if (!query) return true;
    // A complete water name can itself contain fish terms (Little White Salmon).
    if (names.some(function (name) { return normalize(name) === query; })) return true;
    var words = query.split(" ");
    var locations = normalize(names.concat(places).join(" ")).split(" ");
    var named = new Set();
    names.forEach(function (name) {
      var parts = normalize(name).split(" ");
      // Mark adjacent name tokens by position. A repeated word outside the
      // name still needs evidence of its own ("Green Lake green sunfish").
      words.forEach(function (w, i) {
        if (!i || !/^(lake|river|pond|creek|reservoir|bay|sound)$/.test(w)) return;
        if (parts.some(function (v, j) { return v === w && j && parts[j - 1].indexOf(words[i - 1]) === 0; })) named.add(i);
      });
    });
    var bound = new Set();
    words.forEach(function (t, i) {
      if (!named.has(i) && modifiers.has(t) && words[i + 1] && hasPrefix(groups, words[i + 1])) {
        bound.add(i);
        bound.add(i + 1);
      }
    });
    var fishWords = words.filter(function (t, i) {
      return bound.has(i) || !hasPrefix(locations, t);
    });
    if (!fishWords.length) return true;
    return species.some(function (label) {
      var terms = normalize(label).split(" ");
      return fishWords.every(function (t) { return hasPrefix(terms, t); });
    });
  }
  function matches(p, q) {
    return matchesWater(q, [p.name, p.locality], [p.county, p.region, "County WA lake shore bank fishing"],
      p.fish.map(function (f) {
        var program = p.note && f === "Rainbow trout" ? " triploid" : "";
        return f + " " + (ALIASES[f] || "") + program;
      }));
  }
  function filterMatch(p, ids) {
    if (!ids || !ids.length) return true;
    return ids.some(function (id) {
      var term = normalize(id);
      return p.fish.some(function (f) {
        return (" " + normalize(f) + " ").indexOf(" " + term + " ") >= 0;
      });
    });
  }
  function search(q, filter) {
    if (!normalize(q) && !(filter && filter.length)) return [];
    return profiles.filter(function (p) { return matches(p, q) && filterMatch(p, filter); });
  }
  function specFor(p) {
    return {
      id: "lake-profile:" + p.id, kind: "lake", kindLabel: "Agency lake profile", name: p.name,
      lat: p.coords[1], lon: p.coords[0],
      meta: p.region + " · " + (p.county.indexOf("/") >= 0 ? "Multiple counties" : p.county + " County") + " · WDFW reference",
      answer: "Water-center map point, not an access point. Listed fish and access references are not live fishing or access status.",
      fish: { species: p.fish.slice(0, 8).map(function (label) { return { label: label }; }),
        foldLabel: p.fish.length > 8 ? "More listed fish (" + (p.fish.length - 8) + ")" : "Profile note", lines: p.fish.slice(8).concat(p.note ? [p.note] : []) },
      recon: { facts: [{ k: "Shore reference", v: p.shore }, { k: "Coverage", v: "Agency lake profile; no verified bank-level position or depth." }] },
      stockedCreel: {}, // Prevent unrelated marine creel hydration.
      when: {
        banner: { title: "Before fishing or keeping fish", text: "Verify current regulations, emergency changes, access, license and fish-consumption advisories." + (p.id === "franklin-roosevelt-lake" ? " Special sturgeon rules and a fish-consumption advisory apply; verify current details." : "") },
        links: [{ label: "WDFW lake profile", url: p.url }, { label: "Fish-consumption advisories", url: DOH }]
      },
      sources: [{ title: "WDFW lake profile (reference checked " + p.checked + ")", url: p.url, kind: "WDFW" },
        { title: "WA Department of Health fish advisories", url: DOH, kind: "Agency" },
        { title: "WDFW fishing licenses", url: LICENSE, kind: "WDFW" }],
      onWire: function (cardEl) {
        // The source point represents the water, not a legal or navigable destination.
        var directions = cardEl.querySelector(".rb-acts a.go");
        if (directions) directions.remove();
      }
    };
  }
  function open(id) {
    var p = profiles.find(function (r) { return r.id === id; });
    if (p && window.SalishRecon && window.SalishRecon.open) {
      window.SalishRecon.open(specFor(p), p.coords.slice());
    }
  }
  var provider = {
    name: "Agency lake profiles", rank: 29,
    examples: ["Channel catfish", "Eastern Washington panfish", "Angle Lake"],
    search: function (q) {
      return search(q).map(function (p) {
        return { title: p.name, sub: p.region + " · WDFW fish & shore references", icon: "lake",
          action: function () { open(p.id); } };
      });
    }
  };
  if (window.SalishSearch && window.SalishSearch.register) window.SalishSearch.register(provider);
  else (window.SalishSearchPending = window.SalishSearchPending || []).push(provider);
  window.SalishWaterProfiles = { search: search, open: open, matchesWater: matchesWater };
})();
