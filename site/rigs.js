// SalishTides "Rigs & knots": a full-screen sheet of knots, saltwater rigs and
// river & lake rigs, each with a big labeled drawing, a step-by-step
// carousel, sourced tips and links to the knots it uses.
//  - Open it with window.SalishRigs.open({tab, id, species}).
//      tab: "knots" | "salt" | "river"; id: an item to open directly;
//      species: "coho" or ["coho","pink"] to filter (default: the app's pick).
//  - Follows the app's species pick: window event "salish:species" with
//    {detail:{id}} or {detail:{ids:[...]}} ("all" or [] clears).
//  - window.SalishRigs.linkify(el) fills <span class="sp-rig" data-sp data-m>
//    placeholders (species guide method rows) with a "See the rig" link when a
//    rig fits that species and method; nothing is shown when none does.
//  - Any element with data-rig="<id>" opens that item.
// Reads ./data/rigs.json (built by scripts/build_rigs.py from data/rigs/).
// Drawings are fetched and inlined after sanitizing (SVG shapes and text only).
// Styles live in app.css under "rigs & knots".
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var TABS = [
    { id: "knots", label: "Knots" },
    { id: "salt", label: "Saltwater" },
    { id: "river", label: "River & lake" }
  ];
  var FISH = {
    chinook: ["Chinook", "#8FB8DE"], coho: ["Coho", "#C9D6E3"], pink: ["Pink", "#E9A6B8"], chum: ["Chum", "#B7A6E0"],
    sockeye: ["Sockeye", "#E0715F"], halibut: ["Halibut", "#D8C08A"], lingcod: ["Lingcod", "#7FC79A"], rockfish: ["Rockfish", "#E39A6B"],
    steelhead: ["Steelhead", "#9FC6C0"], trout: ["Trout", "#B9D88A"], kokanee: ["Kokanee", "#E58C7A"], bass: ["Bass", "#A8B87A"], perch: ["Perch", "#E2C866"]
  };
  var ORDER = Object.keys(FISH);
  var LEVEL = { beginner: "Beginner", intermediate: "Intermediate", pro: "Pro" };
  var KIND = { knot: "Knot", rig: "Rig", lure: "Lure" };
  var KEY = "st-rigs-tab";
  var dataP = null, data = null, loadFailed = false, byId = {};
  var ui = null, uid = 0, svgCache = {};

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https?:\/\//i.test(u || "") ? u : "#"; }
  function fishName(id) { return FISH[id] ? FISH[id][0] : String(id || "").replace(/^./, function (c) { return c.toUpperCase(); }); }
  function fishColor(id) { return FISH[id] ? FISH[id][1] : "#AEB9C5"; }
  function tabOf(it) { return it.kind === "knot" ? "knots" : (it.water && it.water[0] === "salt" ? "salt" : "river"); }

  function load() {
    if (!dataP) {
      loadFailed = false;
      dataP = (window.fetchOnce ? window.fetchOnce("./data/rigs.json") : fetch("./data/rigs.json", { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }))
        .then(function (d) {
          data = d && Array.isArray(d.items) ? d : { items: [] };
          byId = {};
          data.items.forEach(function (it) { byId[it.id] = it; });
          return data;
        })
        .catch(function () {
          loadFailed = true;
          dataP = null;
          data = { items: [] };
          byId = {};
          return data;
        });
    }
    return dataP;
  }

  // ---------- SVG sanitizer ----------
  // Rebuilds the drawing from scratch with only shape/text elements and
  // presentation attributes. Class rules from <style> are folded into inline
  // styles (so nothing leaks into the page), and ids are prefixed so several
  // drawings can share one page.
  var EL = {}; "svg g path line circle rect ellipse polyline polygon text tspan defs marker linearGradient stop clipPath use title".split(" ").forEach(function (t) { EL[t.toLowerCase()] = t; });
  var AT = {}; ("viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry d points dx dy rotate textLength lengthAdjust fill fill-opacity fill-rule clip-rule " +
    "stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity stroke-miterlimit opacity transform " +
    "text-anchor dominant-baseline alignment-baseline baseline-shift font-family font-size font-weight font-style letter-spacing word-spacing " +
    "offset stop-color stop-opacity refX refY markerWidth markerHeight markerUnits orient marker-start marker-mid marker-end clip-path clipPathUnits " +
    "gradientUnits gradientTransform spreadMethod vector-effect paint-order visibility display id href xlink:href role aria-label aria-hidden aria-labelledby style").split(" ").forEach(function (a) { AT[a.toLowerCase()] = a; });
  var BAD_VAL = /javascript:|data:|expression\s*\(|@import|behavior\s*:|-moz-binding|url\(\s*['"]?(?!#)/i;

  function styleRules(doc) {
    var rules = {};
    Array.prototype.forEach.call(doc.getElementsByTagName("style"), function (st) {
      String(st.textContent || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^{}]+)\{([^{}]*)\}/g, function (_, sel, body) {
        sel.split(",").forEach(function (s) {
          var m = /^\s*\.([A-Za-z0-9_-]+)\s*$/.exec(s); // only plain ".class" selectors
          if (m) rules[m[1]] = (rules[m[1]] ? rules[m[1]] + ";" : "") + body.trim();
        });
        return "";
      });
    });
    return rules;
  }
  function cleanStyle(s, pfx) {
    return String(s || "").split(";").map(function (d) { return d.trim(); }).filter(function (d) {
      return d && /^[a-z-]+\s*:/i.test(d) && !BAD_VAL.test(d);
    }).map(function (d) { return d.replace(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/g, "url(#" + pfx + "$1)"); }).join(";");
  }
  function sanitize(text, pfx) {
    var doc;
    try { doc = new DOMParser().parseFromString(text, "image/svg+xml"); } catch (e) { return null; }
    var root = doc && doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) return null;
    var rules = styleRules(doc);
    function copy(src) {
      var tag = EL[String(src.localName || src.nodeName).toLowerCase()];
      if (!tag) return null;
      var out = document.createElementNS(NS, tag), style = "";
      Array.prototype.forEach.call(src.attributes, function (a) {
        var name = a.name, low = name.toLowerCase(), v = a.value;
        if (low === "class") { v.split(/\s+/).forEach(function (c) { if (rules[c]) style += rules[c] + ";"; }); return; }
        if (low.indexOf("on") === 0 || !AT[low]) return;
        if (low === "style") { style += v + ";"; return; }
        if (low === "href" || low === "xlink:href") {
          if (!/^#[A-Za-z0-9_.:-]+$/.test(v)) return;
          out.setAttribute("href", "#" + pfx + v.slice(1));
          return;
        }
        if (BAD_VAL.test(v)) return;
        if (low === "id") v = pfx + v;
        else if (low === "aria-labelledby") v = v.split(/\s+/).map(function (x) { return x && pfx + x; }).join(" ");
        else v = v.replace(/url\(\s*['"]?#([^)'"]+)['"]?\s*\)/g, "url(#" + pfx + "$1)");
        out.setAttribute(AT[low], v);
      });
      style = cleanStyle(style, pfx);
      if (style) out.setAttribute("style", style);
      Array.prototype.forEach.call(src.childNodes, function (n) {
        if (n.nodeType === 3) { if (tag === "text" || tag === "tspan" || tag === "title") out.appendChild(document.createTextNode(n.nodeValue)); }
        else if (n.nodeType === 1) { var c = copy(n); if (c) out.appendChild(c); }
      });
      return out;
    }
    var svg = copy(root);
    if (!svg) return null;
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("focusable", "false");
    return svg;
  }
  function isLightTheme() { return document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "light"; }
  function themedPath(path) {
    return isLightTheme() && /^rigs\/[^/]+\.svg$/.test(path || "") ? path.replace(/^rigs\//, "rigs/print/") : path;
  }
  function getSVG(path) {
    if (!/^rigs\/[a-z0-9][a-z0-9\/-]*\.svg$/.test(path || "")) return Promise.resolve(null);
    var src = themedPath(path);
    if (!svgCache[src]) {
      svgCache[src] = fetch("./" + src).then(function (r) {
        if (!r.ok) {
          if (src !== path) return fetch("./" + path).then(function (r2) { if (!r2.ok) throw new Error("HTTP " + r2.status); return r2.text(); });
          throw new Error("HTTP " + r.status);
        }
        return r.text();
      }).catch(function () { delete svgCache[src]; return ""; });
    }
    return svgCache[src].then(function (t) { return t ? sanitize(t, "rg" + (++uid) + "-") : null; });
  }
  function inlineInto(host, path, alt) {
    host.classList.add("rg-loading");
    return getSVG(path).then(function (svg) {
      host.classList.remove("rg-loading");
      host.textContent = "";
      if (svg) host.appendChild(svg);
      else {
        host.innerHTML = window.SalishState
          ? window.SalishState.box({ kind: "error", title: (alt || "Drawing") + " unavailable right now", detail: "Check your connection and retry.", retryLabel: "Retry" })
          : '<p class="rg-miss">' + esc(alt || "Drawing") + " could not load.</p>";
        var rb = host.querySelector("[data-st-retry]");
        if (rb) rb.addEventListener("click", function () { inlineInto(host, path, alt); });
      }
      return svg;
    });
  }

  // ---------- zoom: pinch, double-tap, ctrl+wheel, +/- buttons ----------
  function zoomable(box, inner) {
    var s = 1, tx = 0, ty = 0, pts = {}, n = 0, g = null, lastTap = 0, lastXY = null, MAX = 5;
    function rel(e) { var r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function apply(anim) {
      var w = box.clientWidth, h = box.clientHeight;
      s = Math.min(MAX, Math.max(1, s));
      if (s === 1) { tx = 0; ty = 0; }
      tx = Math.min(0, Math.max(w - w * s, tx));
      ty = Math.min(0, Math.max(h - h * s, ty));
      inner.style.transition = anim ? "transform .22s cubic-bezier(.2,.8,.2,1)" : "none";
      inner.style.transform = "translate(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px) scale(" + s.toFixed(3) + ")";
      box.style.touchAction = s > 1 ? "none" : "pan-y";
      box.classList.toggle("zoomed", s > 1.01);
      if (out) out.textContent = Math.round(s * 100) + "%";
    }
    function zoomAt(ns, cx, cy, anim) {
      ns = Math.min(MAX, Math.max(1, ns));
      var k = ns / s;
      tx = cx - (cx - tx) * k; ty = cy - (cy - ty) * k; s = ns;
      apply(anim);
    }
    function mid() {
      var a = [], k;
      for (k in pts) a.push(pts[k]);
      return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2, d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1 };
    }
    box.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pts[e.pointerId] = rel(e); n++;
      try { box.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
      if (n === 2) { var m = mid(); g = { pinch: true, m: m, s: s, tx: tx, ty: ty, moved: true }; }
      else if (n === 1) { g = { x: pts[e.pointerId].x, y: pts[e.pointerId].y, tx: tx, ty: ty, moved: false }; }
      if (e.pointerType === "mouse") e.preventDefault();
    });
    box.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId] || !g) return;
      pts[e.pointerId] = rel(e);
      if (n >= 2 && g.pinch) {
        var m = mid(), ns = Math.min(MAX, Math.max(1, g.s * m.d / g.m.d));
        var px = (g.m.x - g.tx) / g.s, py = (g.m.y - g.ty) / g.s; // content point under the first midpoint
        s = ns; tx = m.x - px * ns; ty = m.y - py * ns;
        apply(false);
        e.preventDefault();
      } else if (n === 1) {
        var p = pts[e.pointerId], dx = p.x - g.x, dy = p.y - g.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) g.moved = true;
        if (s > 1) { tx = g.tx + dx; ty = g.ty + dy; apply(false); e.preventDefault(); }
      }
    });
    function up(e) {
      if (!pts[e.pointerId]) return;
      var p = pts[e.pointerId], wasPinch = g && g.pinch, moved = g && g.moved;
      delete pts[e.pointerId]; n = Math.max(0, n - 1);
      if (n === 1) { var k; for (k in pts) g = { x: pts[k].x, y: pts[k].y, tx: tx, ty: ty, moved: true }; return; }
      g = null;
      if (e.type === "pointercancel" || wasPinch || moved) { lastTap = 0; return; }
      var now = Date.now();
      if (now - lastTap < 350 && lastXY && Math.hypot(p.x - lastXY.x, p.y - lastXY.y) < 30) {
        lastTap = 0;
        if (s > 1.01) { s = 1; apply(true); } else zoomAt(2.5, p.x, p.y, true);
      } else { lastTap = now; lastXY = p; }
    }
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("wheel", function (e) {
      if (!e.ctrlKey && s === 1) return; // plain wheel scrolls the page until zoomed
      e.preventDefault();
      var p = rel(e);
      if (e.ctrlKey) zoomAt(s * Math.exp(-e.deltaY / 180), p.x, p.y, false);
      else { tx -= e.deltaX; ty -= e.deltaY; apply(false); }
    }, { passive: false });
    var out = box.querySelector(".rg-zv");
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-z]");
      if (!b) return;
      var w = box.clientWidth / 2, h = box.clientHeight / 2, z = b.getAttribute("data-z");
      if (z === "in") zoomAt(s * 1.6, w, h, true);
      else if (z === "out") zoomAt(s / 1.6, w, h, true);
      else { s = 1; apply(true); }
    });
    apply(false);
    return { reset: function () { s = 1; apply(false); } };
  }

  // ---------- markup ----------
  var ICON = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
    knot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h5c2 0 3-2 4-4s2-4 4-4 3 2 2 4-3 4-5 4"/><path d="M21 12h-5c-2 0-3 2-4 4s-2 4-4 4-3-2-2-4 3-4 5-4"/></svg>',
    zin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg>',
    zout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    zfit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>'
  };
  function levelBadge(lv) { return '<span class="rg-lv rg-lv-' + esc(lv) + '">' + esc(LEVEL[lv] || lv) + "</span>"; }
  function fishChips(ids, small) {
    return (ids || []).map(function (f) {
      return '<button type="button" class="rg-fish' + (small ? " sm" : "") + '" data-fish="' + esc(f) + '" style="--c:' + fishColor(f) + '"><i aria-hidden="true"></i>' + esc(fishName(f)) + "</button>";
    }).join("");
  }
  function cite(src) {
    var a = Array.isArray(src) ? src : [src];
    return a.map(function (n) { return '<sup><a href="#" data-src="' + esc(n) + '" aria-label="Source ' + esc(n) + '">[' + esc(n) + "]</a></sup>"; }).join("");
  }

  function shell() {
    var el = document.createElement("div");
    el.className = "rg";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Rigs and knots");
    el.innerHTML = '<div class="rg-in">' +
      '<div class="rg-top"><button type="button" class="rg-back" aria-label="Back to all rigs and knots" hidden>' + ICON.back + '</button>' +
      '<div class="rg-tt"><h2>Rigs &amp; knots</h2><p>Tie it at home, fish it on the water</p></div>' +
      '<button type="button" class="rg-x" aria-label="Close rigs and knots">×</button></div>' +
      '<div class="rg-listv">' +
      '<div class="rg-seg" role="tablist" aria-label="Kind">' + TABS.map(function (t) {
        return '<button type="button" role="tab" class="rg-segb" data-tab="' + t.id + '" aria-selected="false">' + esc(t.label) + '<span class="rg-n"></span></button>';
      }).join("") + "</div>" +
      '<div class="rg-chips" role="group" aria-label="Filter by fish"></div>' +
      '<div class="rg-list" role="tabpanel" aria-live="polite"><p class="rg-note">Loading…</p></div></div>' +
      '<div class="rg-detail" hidden></div></div>';
    return el;
  }

  function visible(it) {
    var f = ui.filter;
    if (!f.length) return true;
    return (it.for || []).some(function (x) { return f.indexOf(x) >= 0; });
  }
  function paintChips() {
    var have = {};
    data.items.forEach(function (it) { (it.for || []).forEach(function (f) { have[f] = 1; }); });
    var ids = ORDER.filter(function (f) { return have[f]; }).concat(Object.keys(have).filter(function (f) { return ORDER.indexOf(f) < 0; }).sort());
    var on = ui.filter;
    ui.chips.innerHTML = '<button type="button" class="rg-fish" data-fish="all" aria-pressed="' + !on.length + '" style="--c:#5FB3A3"><i aria-hidden="true"></i>All fish</button>' +
      fishChips(ids).replace(/data-fish="([^"]+)"/g, function (m, id) { return m + ' aria-pressed="' + (on.indexOf(id) >= 0) + '"'; });
  }
  function paintList() {
    if (!ui || !data) return;
    var tab = ui.tab, all = data.items.filter(function (it) { return tabOf(it) === tab; });
    Array.prototype.forEach.call(ui.seg.children, function (b) {
      var t = b.getAttribute("data-tab"), on = t === tab;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      var c = data.items.filter(function (it) { return tabOf(it) === t && visible(it); }).length;
      b.querySelector(".rg-n").textContent = c;
    });
    paintChips();
    var list = all.filter(visible);
    if (loadFailed || !data.items.length) {
      ui.list.innerHTML = window.SalishState
        ? window.SalishState.box({ kind: "error", title: "Rigs and knots unavailable right now", detail: "Check your connection and try again.", retryLabel: "Retry" })
        : '<p class="rg-note">Rigs and knots unavailable right now. Check your connection and try again.</p>';
      return;
    }
    if (!list.length) {
      ui.list.innerHTML = '<div class="rg-empty"><p>No ' + esc(tab === "knots" ? "knots" : tab === "salt" ? "saltwater rigs" : "river or lake rigs") + " for " +
        esc(ui.filter.map(fishName).join(", ")) + ' yet.</p><button type="button" class="rg-clear" data-fish="all">Show all fish</button></div>';
      return;
    }
    ui.list.innerHTML = list.map(function (it) {
      var steps = (it.steps || []).length;
      return '<button type="button" class="rg-item" data-open="' + esc(it.id) + '">' +
        '<span class="rg-th"><img src="./' + esc(it.diagram) + '" alt="" loading="lazy" decoding="async"></span>' +
        '<span class="rg-tx"><span class="rg-meta">' + levelBadge(it.level) + '<span class="rg-k">' + esc(KIND[it.kind] || it.kind) + " · " + steps + " step" + (steps === 1 ? "" : "s") + "</span></span>" +
        "<b>" + esc(it.name) + "</b><span class=\"rg-one\">" + esc(it.one_line) + '</span><span class="rg-for">' +
        (it.for || []).slice(0, 4).map(function (f) { return '<i style="--c:' + fishColor(f) + '">' + esc(fishName(f)) + "</i>"; }).join("") +
        ((it.for || []).length > 4 ? "<i>+" + ((it.for || []).length - 4) + "</i>" : "") + "</span></span></button>";
    }).join("");
  }

  function setTab(t, focus) {
    if (!TABS.some(function (x) { return x.id === t; })) return;
    ui.tab = t;
    try { localStorage.setItem(KEY, t); } catch (e) { /* private mode */ }
    paintList();
    if (focus) { var b = ui.seg.querySelector('[data-tab="' + t + '"]'); if (b) b.focus(); }
  }
  function setFilter(ids) {
    ui.filter = (ids || []).filter(function (x) { return x && x !== "all"; });
    paintList();
  }

  function detail(it, opts) {
    var d = ui.detail, h = "";
    var tips = it.tips || [], knots = (it.knots || []).filter(function (k) { return byId[k]; }), steps = it.steps || [];
    h += '<header class="rg-hero"><div class="rg-meta">' + levelBadge(it.level) + '<span class="rg-k">' + esc(KIND[it.kind] || it.kind) + " · " +
      esc((it.water || []).map(function (w) { return w === "salt" ? "saltwater" : w; }).join(", ")) + "</span></div>" +
      "<h3>" + esc(it.name) + '</h3><p class="rg-one">' + esc(it.one_line) + "</p>" +
      '<div class="rg-forrow"><span>For</span>' + fishChips(it.for, true) + "</div></header>";
    var hasParts = !!(it.parts && it.parts.length);
    h += '<div class="rg-split' + (hasParts ? " has-parts" : "") + '">';
    h += '<figure class="rg-fig"><div class="rg-zoom" tabindex="0" aria-label="Labeled drawing. Pinch, double-tap or use the plus and minus buttons to zoom.">' +
      '<div class="rg-zin"></div>' +
      '<div class="rg-zc"><button type="button" data-z="out" aria-label="Zoom out">' + ICON.zout + '</button><span class="rg-zv" aria-live="polite">100%</span>' +
      '<button type="button" data-z="in" aria-label="Zoom in">' + ICON.zin + '</button><button type="button" data-z="fit" aria-label="Fit drawing">' + ICON.zfit + "</button></div></div>" +
      '<figcaption>Pinch or double-tap to zoom</figcaption></figure>';
    if (hasParts) {
      h += '<section class="rg-sec"><h4>Parts <span>' + it.parts.length + '</span></h4><ol class="rg-parts">' + it.parts.map(function (p) {
        return "<li><b>" + esc(p.name) + "</b>" + (p.note ? "<span>" + esc(p.note) + "</span>" : "") + "</li>";
      }).join("") + "</ol></section>";
    }
    h += "</div>";
    if (steps.length) {
      h += '<section class="rg-sec rg-car" aria-roledescription="carousel" aria-label="Steps"><h4>Step by step <span class="rg-cnt">1 / ' + steps.length + "</span></h4>" +
        '<div class="rg-stage">' +
        '<div class="rg-track" tabindex="0" aria-label="Steps, swipe or use arrow keys">' + steps.map(function (s, i) {
          return '<div class="rg-slide" role="group" aria-roledescription="slide" aria-label="Step ' + (i + 1) + " of " + steps.length + '">' +
            '<div class="rg-sv" data-svg="' + esc(s.svg) + '"></div><p><b>' + (i + 1) + "</b>" + esc(s.text) + "</p></div>";
        }).join("") + "</div></div>" +
        '<div class="rg-nav"><button type="button" class="rg-arr prev" aria-label="Previous step" disabled>' + ICON.prev + "</button>" +
        '<div class="rg-dots" role="tablist" aria-label="Choose a step">' + steps.map(function (s, i) {
          return '<button type="button" role="tab" data-go="' + i + '" aria-label="Step ' + (i + 1) + '" aria-selected="' + (i === 0) + '"></button>';
        }).join("") + "</div>" +
        '<button type="button" class="rg-arr next" aria-label="Next step"' + (steps.length < 2 ? " disabled" : "") + ">" + ICON.next + "</button></div></section>";
    }
    if (knots.length) {
      h += '<section class="rg-sec"><h4>' + (it.kind === "knot" ? "Related knots" : "Knots used") + '</h4><div class="rg-knots">' + knots.map(function (k) {
        return '<button type="button" class="rg-kn" data-open="' + esc(k) + '">' + ICON.knot + "<span><b>" + esc(byId[k].name) + "</b><small>" + esc(LEVEL[byId[k].level] || "") + " · " + (byId[k].steps || []).length + " steps</small></span></button>";
      }).join("") + "</div></section>";
    }
    if (tips.length) h += '<section class="rg-sec"><h4>Tips</h4><ul class="rg-tips">' + tips.map(function (t) { return "<li>" + esc(t.text) + cite(t.source) + "</li>"; }).join("") + "</ul></section>";
    h += '<p class="rg-rule">Hook rules, seasons and limits change. Check the <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW sport fishing rules ↗</a> before every trip.</p>';
    if (window.SalishMoney) h += window.SalishMoney.rigGear(it); // empty until an affiliate program is approved
    if (it.sources && it.sources.length) {
      var tagOf = window.SalishRecon && window.SalishRecon.sourceTag;
      h += '<section class="rg-sec"><details class="srcbox"><summary>Sources (' + it.sources.length + ')</summary><ol class="rg-src">' + it.sources.map(function (s) {
        var tag = tagOf ? tagOf(s) : (s.kind === "forum" ? "Forum" : s.kind);
        return '<li data-n="' + esc(s.n) + '"><span class="n">' + esc(s.n) + '</span><span><a href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title || s.url) + " ↗</a>" +
          '<br><span class="meta">' + esc([tag, s.as_of ? "checked " + s.as_of : ""].filter(Boolean).join(" · ")) + "</span></span></li>";
      }).join("") + "</ol></details></section>";
    }
    d.innerHTML = h;
    // drawing + zoom
    var box = d.querySelector(".rg-zoom"), zin = d.querySelector(".rg-zin");
    zoomable(box, zin);
    zin.setAttribute("data-svg", it.diagram);
    zin.setAttribute("data-alt", it.name);
    inlineInto(zin, it.diagram, it.name);
    // steps
    var car = d.querySelector(".rg-car");
    if (car) carousel(car, opts && opts.step);
  }

  function carousel(car, start) {
    var track = car.querySelector(".rg-track"), slides = track.children, dots = car.querySelectorAll(".rg-dots button");
    var prev = car.querySelector(".prev"), next = car.querySelector(".next"), cnt = car.querySelector(".rg-cnt"), cur = 0, t = null;
    Array.prototype.forEach.call(car.querySelectorAll(".rg-sv"), function (sv, i) {
      inlineInto(sv, sv.getAttribute("data-svg"), "Step " + (i + 1));
    });
    function mark(i) {
      cur = i;
      cnt.textContent = (i + 1) + " / " + slides.length;
      prev.disabled = i <= 0; next.disabled = i >= slides.length - 1;
      Array.prototype.forEach.call(dots, function (b, j) { b.setAttribute("aria-selected", String(j === i)); });
      Array.prototype.forEach.call(slides, function (s, j) { s.setAttribute("aria-hidden", String(j !== i)); });
    }
    function go(i, smooth) {
      i = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: i * track.clientWidth, behavior: smooth === false ? "auto" : "smooth" });
      mark(i);
    }
    track.addEventListener("scroll", function () {
      clearTimeout(t);
      t = setTimeout(function () { var w = track.clientWidth || 1, i = Math.round(track.scrollLeft / w); if (i !== cur) mark(i); }, 60);
    }, { passive: true });
    prev.addEventListener("click", function () { go(cur - 1); });
    next.addEventListener("click", function () { go(cur + 1); });
    car.querySelector(".rg-dots").addEventListener("click", function (e) { var b = e.target.closest("[data-go]"); if (b) go(+b.getAttribute("data-go")); });
    track.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { e.preventDefault(); go(cur + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); go(cur - 1); }
    });
    addEventListener("resize", function () { if (track.isConnected) track.scrollLeft = cur * track.clientWidth; });
    mark(0);
    if (start) requestAnimationFrame(function () { go(start - 1, false); });
  }

  function showItem(id, opts, fromList) {
    var it = byId[id];
    if (!it || !ui) return;
    if (fromList !== false && !ui.cur) ui.listScroll = ui.inner.scrollTop;
    ui.cur = id;
    ui.listv.hidden = true;
    ui.detail.hidden = false;
    ui.back.hidden = false;
    ui.title.innerHTML = "<h2>Rigs &amp; knots</h2><p>" + esc(TABS.filter(function (t) { return t.id === tabOf(it); })[0].label) + " · " + esc(it.name.replace(/\s*\(.*\)$/, "")) + "</p>";
    detail(it, opts);
    ui.inner.scrollTop = 0;
    ui.back.focus({ preventScroll: true });
  }
  function showList() {
    if (!ui) return;
    ui.cur = null;
    ui.detail.hidden = true;
    ui.detail.innerHTML = "";
    ui.listv.hidden = false;
    ui.back.hidden = true;
    ui.title.innerHTML = "<h2>Rigs &amp; knots</h2><p>Tie it at home, fish it on the water</p>";
    paintList();
    ui.inner.scrollTop = ui.listScroll || 0;
    var b = ui.seg.querySelector('[aria-selected="true"]');
    if (b) b.focus({ preventScroll: true });
  }

  function appSpecies() {
    var S = window.SalishSpecies;
    try { var v = S && S.selected && S.selected(); return v && v !== "all" ? [v] : []; } catch (e) { return []; }
  }

  function open(opts) {
    opts = opts || {};
    if (!ui) {
      var el = shell();
      ui = { el: el, inner: el.querySelector(".rg-in"), seg: el.querySelector(".rg-seg"), chips: el.querySelector(".rg-chips"), list: el.querySelector(".rg-list"),
        listv: el.querySelector(".rg-listv"), detail: el.querySelector(".rg-detail"), back: el.querySelector(".rg-back"), title: el.querySelector(".rg-tt"),
        tab: "knots", filter: [], cur: null, lastFocus: document.activeElement, listScroll: 0 };
      try { var saved = localStorage.getItem(KEY); if (saved) ui.tab = saved; } catch (e) { /* private mode */ }
      wireShell(el);
      document.body.appendChild(el);
      if (window.SalishFetch && window.SalishFetch.pinBelow) window.SalishFetch.pinBelow(el.querySelector(".rg-top"), ui.inner, "--rg-top-h"); // the Kind row sticks right under the header
      requestAnimationFrame(function () { requestAnimationFrame(function () { if (ui) el.classList.add("open"); }); });
      ui.el.querySelector(".rg-x").focus({ preventScroll: true });
    }
    var sp = opts.species != null ? (Array.isArray(opts.species) ? opts.species : [opts.species]) : (ui.filter.length ? ui.filter : appSpecies());
    ui.filter = sp.filter(function (x) { return x && x !== "all"; });
    if (opts.tab) ui.tab = opts.tab;
    if (!TABS.some(function (x) { return x.id === ui.tab; })) ui.tab = "knots";
    return load().then(function () {
      if (!ui) return;
      if (opts.id && byId[opts.id]) {
        if (!opts.tab) ui.tab = tabOf(byId[opts.id]);
        paintList();
        showItem(opts.id, opts, false);
      } else showList();
    });
  }
  function close() {
    if (!ui) return;
    var u = ui; ui = null;
    u.el.classList.remove("open");
    setTimeout(function () { u.el.remove(); }, 260);
    if (u.lastFocus && u.lastFocus.isConnected && u.lastFocus.focus) u.lastFocus.focus({ preventScroll: true });
  }

  function wireShell(el) {
    el.addEventListener("click", function (e) {
      if (e.target === el) { close(); return; }
      if (e.target.closest(".rg-x")) { close(); return; }
      if (e.target.closest(".rg-back")) { showList(); return; }
      if (e.target.closest(".rg-list [data-st-retry]")) {
        ui.list.innerHTML = '<p class="rg-note">Loading…</p>';
        load().then(paintList);
        return;
      }
      var tb = e.target.closest("[data-tab]");
      if (tb) { setTab(tb.getAttribute("data-tab")); return; }
      var op = e.target.closest("[data-open]");
      if (op) { showItem(op.getAttribute("data-open")); return; }
      var fb = e.target.closest("[data-fish]");
      if (fb) {
        var f = fb.getAttribute("data-fish");
        if (f === "all") setFilter([]);
        else if (fb.closest(".rg-chips")) {
          var cur = ui.filter.slice(), i = cur.indexOf(f);
          if (i >= 0) cur.splice(i, 1); else cur.push(f);
          setFilter(cur);
        } else { // a "For" chip in a detail: back to the list for that fish
          ui.filter = [f];
          showList();
        }
        return;
      }
      var src = e.target.closest("a[data-src]");
      if (src) {
        e.preventDefault();
        var li = ui.detail.querySelector('.rg-src li[data-n="' + src.getAttribute("data-src") + '"]');
        if (li) { li.scrollIntoView({ behavior: "smooth", block: "center" }); if (li.animate) li.animate([{ background: "rgba(95,179,163,.28)" }, { background: "rgba(95,179,163,0)" }], { duration: 1400 }); }
      }
    });
    ui.seg.addEventListener("keydown", function (e) {
      var i = TABS.map(function (t) { return t.id; }).indexOf(ui.tab);
      if (e.key === "ArrowRight") { e.preventDefault(); setTab(TABS[(i + 1) % TABS.length].id, true); }
      if (e.key === "ArrowLeft") { e.preventDefault(); setTab(TABS[(i + TABS.length - 1) % TABS.length].id, true); }
    });
  }

  // Escape: detail -> list -> closed. Window capture runs before the fish
  // guide's document handler, so Escape closes this screen, not the guide.
  window.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !ui) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (ui.cur) showList(); else close();
  }, true);

  // Follow theme toggles so open rig/knot diagrams swap between dark blackboard and light print ink.
  window.addEventListener("salish:theme", function () {
    if (!ui || !ui.cur) return;
    var zin = ui.detail.querySelector(".rg-zin[data-svg]");
    if (zin) inlineInto(zin, zin.getAttribute("data-svg"), zin.getAttribute("data-alt"));
    Array.prototype.forEach.call(ui.detail.querySelectorAll(".rg-sv[data-svg]"), function (sv, i) {
      inlineInto(sv, sv.getAttribute("data-svg"), "Step " + (i + 1));
    });
  });

  // Follow the app's species pick (single id or a list).
  window.addEventListener("salish:species", function (e) {
    if (!ui) return;
    var d = e.detail || {}, ids = Array.isArray(d.ids) ? d.ids : d.id ? [d.id] : null;
    if (!ids) return;
    ui.filter = ids.filter(function (x) { return x && x !== "all"; });
    if (!ui.cur) paintList();
  });

  // Anything with data-rig="<id>" opens that item (species guide links).
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-rig]");
    if (!a || (ui && ui.el.contains(a))) return;
    e.preventDefault();
    e.stopPropagation();
    var o = { id: a.getAttribute("data-rig") };
    var sp = a.getAttribute("data-rig-sp");
    if (sp) o.species = sp;
    open(o);
  });

  // ---------- species guide method -> rig ----------
  // Keyword groups in priority order; a rig fits when its name/id/kind has the
  // same keyword, it lists the species in "for", and (for a river/lake-only
  // rig) the method itself talks about rivers, lakes or the bank.
  var KEYS = [["downrigger"], ["mooching", "mooch"], ["cut-plug", "cut plug"], ["diver"], ["jig"], ["beach"], ["spreader"], ["swimbait"],
    ["float", "bobber"], ["drift"], ["plunk"], ["plug"], ["spinner"], ["spoon"], ["dodger"], ["wedding ring"]];
  var FRESH = /\b(river|lake|bank|plunk|skagit|baker|stream|creek)/;
  function better(a, b) { // more keywords, then the higher-priority keyword, then the more specific rig
    if (a.score !== b.score) return a.score > b.score;
    if (a.first !== b.first) return a.first < b.first;
    if (a.spec !== b.spec) return a.spec < b.spec;
    return a.idx < b.idx;
  }
  function match(species, method) {
    if (!data || !species || !method) return null;
    var m = String(method).toLowerCase().replace(/\bwithout (an? )?[a-z-]+s?/g, " ");
    var best = null;
    data.items.forEach(function (it, idx) {
      if (it.kind === "knot" || (it.for || []).indexOf(species) < 0) return;
      if ((it.water || []).indexOf("salt") < 0 && !FRESH.test(m)) return;
      var txt = (it.name + " " + it.id.replace(/-/g, " ") + " " + it.id + " " + it.kind).toLowerCase(), score = 0, first = 99;
      KEYS.forEach(function (g, gi) {
        if (g.some(function (k) { return m.indexOf(k) >= 0; }) && g.some(function (k) { return txt.indexOf(k) >= 0; })) { score++; if (gi < first) first = gi; }
      });
      if (!score) return;
      var cand = { it: it, score: score, first: first, spec: (it.for || []).length, idx: idx };
      if (!best || better(cand, best)) best = cand;
    });
    return best ? best.it : null;
  }
  function linkify(root) {
    root = root || document;
    var spots = root.querySelectorAll(".sp-rig[data-sp][data-m]");
    if (!spots.length) return Promise.resolve();
    return load().then(function () {
      Array.prototype.forEach.call(spots, function (s) {
        if (s.getAttribute("data-done")) return;
        s.setAttribute("data-done", "1");
        var sp = s.getAttribute("data-sp"), it = match(sp, s.getAttribute("data-m"));
        if (!it) { s.remove(); return; }
        s.innerHTML = '<button type="button" class="sp-riglink" data-rig="' + esc(it.id) + '" data-rig-sp="' + esc(sp) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><path d="M12 14a4 4 0 1 1-4 4"/><path d="M12 3l3 3"/></svg>' +
          "<span>See the rig<small>" + esc(it.name.replace(/\s*\(.*\)$/, "")) + "</small></span></button>";
      });
    });
  }

  window.SalishRigs = { open: open, close: close, load: load, match: match, linkify: linkify, sanitize: sanitize, isOpen: function () { return !!ui; } };
  // A guide painted before this file ran may already hold placeholders.
  if (document.querySelector(".sp-rig")) linkify(document);
})();
