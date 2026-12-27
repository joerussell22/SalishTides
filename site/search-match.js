// Shared search matching for SalishTides (discover.js, hotspots.js, tests).
// Multi-word queries tokenize and match across a record's searchable fields.
// Ranking: exact title/alias, prefix, all tokens in the title, then all tokens
// across aliases, kind, marine area and other extra fields.
(function (root) {
  "use strict";
  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function tokens(s) {
    var n = norm(s);
    return n ? n.split(" ") : [];
  }
  function allWordStarts(hay, words) {
    return words.every(function (w) { return hay.indexOf(" " + w) >= 0; });
  }
  // q: raw query. title: primary name. more: extra searchable text.
  // aliases: optional list of verified alternate names.
  function score(q, title, more, aliases) {
    var qn = norm(q);
    if (!qn) return 0;
    var words = qn.split(" "), t = norm(title);
    var aliasList = Array.isArray(aliases) ? aliases : [];
    var aliasNorm = aliasList.map(norm).filter(Boolean);
    var extra = [more || ""].concat(aliasList).join(" ");
    var tw = " " + t;
    var aw = " " + t + " " + aliasNorm.join(" ");
    var mw = " " + t + " " + norm(extra);
    var i;
    if (t === qn) return 100;
    for (i = 0; i < aliasNorm.length; i++) if (aliasNorm[i] === qn) return 98;
    if (t.indexOf(qn) === 0) return 90 - Math.min(20, t.length / 10);
    for (i = 0; i < aliasNorm.length; i++) {
      if (aliasNorm[i].indexOf(qn) === 0) return 88 - Math.min(16, aliasNorm[i].length / 10);
    }
    if (allWordStarts(tw, words)) return 70 - Math.min(20, t.length / 10);
    if (allWordStarts(aw, words)) return 60 - Math.min(16, t.length / 10);
    if (allWordStarts(mw, words)) return 40;
    return 0;
  }
  // AO-035 P1: Search shows its results under four headings, in this order. Lessons = Field Book chapters,
  // rigs and knots; Species = fish guide, salmon runs and WDFW species rule pages; Events = derbies;
  // every other provider (places, waters, stations, areas, holes, waypoints) is a map place.
  var GROUPS = ["Places", "Lessons", "Species", "Events"];
  var GROUP_OF = { "Field Book": "Lessons", "Rigs & knots": "Lessons", "Fish": "Species", "Run calendar": "Species", "WDFW rules": "Species", "Derbies": "Events" };
  function group(name) { return GROUP_OF[name] || "Places"; }
  // The one derby classifier (derbies.html calendar and the Search "Events" group): reads only each derby's own
  // status and year. Confirmed = a confirmed season this Pacific year or later; Archive = past, or a confirmed
  // season that has gone by; Awaiting dates = everything else.
  function ptYear() { return +new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric" }); }
  function derbySection(d, year) {
    var y = year || ptYear();
    if (d.status === "past") return "archive";
    if (/\bconfirmed$/i.test(String(d.status || ""))) return +d.year >= y ? "confirmed" : "archive";
    return "awaiting";
  }
  // providers: [{name, search(q)}] in rank order. Returns the non-empty groups in GROUPS order, each with its
  // providers' usable results ({title, action}) kept in rank order. key = the provider's index (for "Show all").
  function groupResults(providers, q) {
    return GROUPS.map(function (g) {
      var lists = [];
      (providers || []).forEach(function (p, pi) {
        if (group(p.name) !== g) return;
        var res = [];
        try { res = p.search(q) || []; } catch (e) { res = []; }
        res = res.filter(function (r) { return r && r.title && typeof r.action === "function"; });
        if (res.length) lists.push({ key: String(pi), name: p.name, res: res });
      });
      return { group: g, lists: lists };
    }).filter(function (x) { return x.lists.length; });
  }
  root.SalishSearchMatch = { norm: norm, tokens: tokens, score: score, GROUPS: GROUPS, group: group, groupResults: groupResults, derbySection: derbySection, ptYear: ptYear };
})(typeof window !== "undefined" ? window : globalThis);
