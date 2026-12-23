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
  root.SalishSearchMatch = { norm: norm, tokens: tokens, score: score };
})(typeof window !== "undefined" ? window : globalThis);
