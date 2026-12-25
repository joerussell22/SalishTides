// SalishTides money links (DESIGN.md section 24). Store/gear/charter links are
// drawn ONLY for affiliate programs Joe has been approved for: an entry in
// ./data/affiliates.json with a non-empty link_template. Until then this file
// draws nothing. Every drawn link carries the disclosure line.
(function () {
  "use strict";
  var cfg = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function loadAffiliates() {
    (window.fetchOnce ? window.fetchOnce("./data/affiliates.json").catch(function () { return null; }) : fetch("./data/affiliates.json").then(function (r) { return r.ok ? r.json() : null; })).then(function (d) { cfg = d; }).catch(function () { cfg = null; });
  }
  if (window.SalishFetch && window.SalishFetch.whenDetails) window.SalishFetch.whenDetails(loadAffiliates);
  else if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(loadAffiliates);
  else loadAffiliates();
  function prog(id) { var p = cfg && cfg.programs && cfg.programs[id]; return p && p.link_template ? p : null; }
  function href(id, url) {
    var p = prog(id); if (!p || !/^https:\/\//.test(url)) return "";
    var out = p.link_template.replace("{url}", p.enc === false ? url : encodeURIComponent(url));
    return /^https:\/\//.test(out) ? out : "";
  }
  function block(items) {
    items = items.filter(function (x) { return x.h; });
    if (!items.length) return "";
    return '<section class="money"><h4>Gear &amp; trips</h4>' + items.map(function (x) {
      return '<a class="money-l" href="' + esc(x.h) + '" target="_blank" rel="sponsored noopener noreferrer">' + esc(x.label) + " ↗</a>";
    }).join("") + '<p class="money-d">Paid link · ' + esc((cfg && cfg.disclosure) || "We may earn a commission.") + "</p></section>";
  }
  // Rig/knot detail: shop this rig's parts.
  function rigGear(it) {
    var p = prog("tackledirect"); if (!p || !it || !it.name) return "";
    var q = encodeURIComponent(it.name.replace(/\s*\(.*\)$/, ""));
    return block([{ h: href("tackledirect", p.target.replace("{q}", q)), label: "Shop parts for this rig" }]);
  }
  // Spot/station card: charter for anglers without a boat.
  function onCard(e) {
    var el = e.detail && e.detail.el, p = prog("fishingbooker");
    if (!el || !p || el.querySelector(".money")) return;
    var html = block([{ h: href("fishingbooker", p.target), label: "Book a Washington fishing charter" }]);
    var body = el.querySelector(".body") || el;
    if (html) body.insertAdjacentHTML("beforeend", html);
  }
  window.addEventListener("salish:card", onCard);
  window.SalishMoney = { rigGear: rigGear, href: href };
})();
