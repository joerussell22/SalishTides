// SalishTides discovery hooks (DESIGN.md core rule: showcase every feature
// without cluttering the map). Nothing here adds a floating bar to the map.
//
//  1. Search: the brand pill in the top bar is the search button ("/" on a
//     keyboard). It opens a full-screen sheet with a rotating "Try: ..."
//     placeholder, quick chips, and results from every provider.
//       window.SalishSearch.open(query?)
//       window.SalishSearch.register({ name, search(q) -> [{title, sub, icon, action}],
//                                      rank?, examples?: ["Shipwreck", ...] })
//     icon: one of the names in ICON below, or an "<svg ..." string.
//     A script that loads before this one can queue providers in
//     window.SalishSearchPending = [provider, ...].
//  2. "Why anglers switch": a 6-card drawer, first visit only (localStorage
//     "st-welcome-v1") and from the About button in the Layers panel.
//     Each card has a small drawing and a "Show me" button. Copy describes
//     only what the app does today. window.SalishWelcome.open().
//  3. Empty states: when the switched-on layers leave nothing in view, one
//     line in the bottom sheet suggests the feature that would help.
//  4. Private waypoints: long-press (right-click on a desktop) the water.
//     The spot sheet shows depth context and "Send to my boat" (GPX 1.1
//     download). Nothing is drawn until Save; saved points live only in this
//     browser (localStorage "st-waypoints"), never uploaded.
//  5. Declutter: monochrome, small markers; compass only when rotated; the
//     attribution folded behind its (i); open floating panels (Layers, 7-day
//     weather) close when the user goes back to the map; wind and launches
//     start off (Layers), depth bands are an opt-in layer.
(function () {
  "use strict";
  var WELCOME_KEY = "st-welcome-v1", WP_KEY = "st-waypoints";
  var HOUR = 3600000;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function pt(t) { return window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(typeof t === "number" ? t : Date.parse(t)) : new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }); }
  function phone() { return window.innerWidth < 900; }
  function map() { return window.SalishMap || null; }
  function call(fn) { try { fn(); } catch (e) { if (window.console) console.warn("SalishTides:", e); } }
  function norm(s) {
    if (window.SalishSearchMatch && window.SalishSearchMatch.norm) return window.SalishSearchMatch.norm(s);
    return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  }

  // ---------- icons (white lines, orange for the moving part, teal water) ----------
  var ICON = {
    current: '<path d="M3 15c3-3 6-3 9 0s6 3 9 0" fill="none" stroke="#5FB3A3" stroke-width="2" stroke-linecap="round"/><path d="M6 9h10m-3-3 3 3-3 3" fill="none" stroke="#F2B35B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    launch: '<path d="M3 19 21 9v10Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 12h7l-1.5 2.5h-4Z" fill="#F2B35B"/>',
    pier: '<path d="M3 9h18M6 9v6M12 9v6M18 9v6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M3 18c3-2 6 2 9 0s6 2 9 0" fill="none" stroke="#5FB3A3" stroke-width="1.8" stroke-linecap="round"/>',
    beach: '<path d="M5 11a7 7 0 0 1 14 0Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 11v8" stroke="#fff" stroke-width="1.8"/><path d="M3 20h18" stroke="#F2B35B" stroke-width="1.8" stroke-linecap="round"/>',
    river: '<path d="M7 3c4 4-4 6 0 10s-4 6 0 8M15 3c4 4-4 6 0 10s-4 6 0 8" fill="none" stroke="#5FB3A3" stroke-width="1.8" stroke-linecap="round"/>',
    lake: '<ellipse cx="12" cy="13" rx="9" ry="5.5" fill="none" stroke="#5FB3A3" stroke-width="1.8"/><path d="M8 13c2-1.5 6-1.5 8 0" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
    stock: '<path d="M3 12c3-4 8-5 12-2l3-3v10l-3-3c-4 3-9 2-12-2Z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><circle cx="19.5" cy="5" r="2" fill="#F2B35B"/>',
    rig: '<path d="M12 2v10" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M12 12a4 4 0 1 1-4 4" fill="none" stroke="#F2B35B" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="4" r="1.6" fill="#fff"/>',
    knot: '<path d="M3 12h4c3 0 3-5 6-5s3 10 0 10-3-5-6-5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M13 12h8" stroke="#F2B35B" stroke-width="1.8" stroke-linecap="round"/>',
    fish: '<path d="M2 12c3-5 9-6 13-2l3-3v10l-3-3c-4 4-10 3-13-2Z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7" cy="11" r="1.2" fill="#F2B35B"/>',
    run: '<rect x="3" y="5" width="18" height="15" rx="3" fill="none" stroke="#fff" stroke-width="1.7"/><path d="M3 10h18" stroke="#fff" stroke-width="1.7"/><path d="M7 14h6" stroke="#F2B35B" stroke-width="2.4" stroke-linecap="round"/>',
    hotspot: '<circle cx="12" cy="12" r="8" fill="none" stroke="#fff" stroke-width="1.7"/><circle cx="12" cy="12" r="3" fill="#F2B35B"/>',
    waypoint: '<path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11Z" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="10" r="2.2" fill="#F2B35B"/>',
    dot: '<circle cx="12" cy="12" r="4" fill="#fff"/>'
  };
  function iconSVG(ic) {
    if (typeof ic === "string" && /^\s*<svg[\s>]/i.test(ic) && !/<script|on\w+=/i.test(ic)) return ic;
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICON[ic] || ICON.dot) + "</svg>";
  }
  var MAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6"/></svg>';

  // ---------- matching ----------
  // Multi-word queries tokenize and match across title, aliases, kind, area.
  // Exact / prefix hits rank first, then all-token title hits, then field hits.
  function score(q, title, more, aliases) {
    if (window.SalishSearchMatch && window.SalishSearchMatch.score) return window.SalishSearchMatch.score(q, title, more, aliases);
    var qn = norm(q);
    if (!qn) return 0;
    var words = qn.split(" "), t = norm(title), m = norm(more || "");
    var tw = (" " + t), mw = (" " + t + " " + m);
    function all(hay) { return words.every(function (w) { return hay.indexOf(" " + w) >= 0; }); }
    if (t === qn) return 100;
    if (t.indexOf(qn) === 0) return 90 - Math.min(20, t.length / 10);
    if (all(tw)) return 70 - Math.min(20, t.length / 10);
    if (all(mw)) return 40;
    return 0;
  }
  function hilite(title, q) {
    var words = norm(q).split(" ").filter(Boolean), out = esc(title);
    if (!words.length) return out;
    // Mark word starts that match a query word (plain ASCII titles; others go unmarked).
    return out.replace(/(^|[^A-Za-z0-9])([A-Za-z0-9]+)/g, function (all, pre, w) {
      var lw = w.toLowerCase(), hit = words.filter(function (q) { return lw.indexOf(q) === 0; })[0];
      return hit ? pre + "<mark>" + w.slice(0, hit.length) + "</mark>" + w.slice(hit.length) : all;
    });
  }

  // ---------- providers ----------
  var providers = [];
  function register(p) {
    if (!p || !p.name || typeof p.search !== "function") return false;
    providers = providers.filter(function (x) { return x.name !== p.name; });
    providers.push(p);
    providers.sort(function (a, b) { return (a.rank == null ? 50 : a.rank) - (b.rank == null ? 50 : b.rank); });
    if (ui) { examples = buildExamples(); render(); }
    return true;
  }
  function top(list, q, title, more, n, aliases) {
    return list.map(function (x) { return { x: x, s: score(q, title(x), more ? more(x) : "", aliases ? aliases(x) : null) }; })
      .filter(function (r) { return r.s > 0; }).sort(function (a, b) { return b.s - a.s; }).slice(0, n || 40)
      .map(function (r) { r.x.__s = r.s; return r.x; });
  }

  // Loaded on first open; each resolves to a list the providers read.
  var lists = { places: null, rigs: null, species: null, stocking: null, links: null };
  function loadLists() {
    if (!lists.places) {
      lists.places = [];
      (window.fetchOnce ? window.fetchOnce("./data/places.geojson").catch(function () { return null; }) : fetch("./data/places.geojson", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }))
        .then(function (fc) { if (fc && fc.features) { lists.places = fc.features.filter(function (f) { return f.geometry && f.properties && f.properties.name; }); render(); } }).catch(function () {});
    }
    if (!lists.links) {
      lists.links = [];
      fetch("./data/search.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { lists.links = (d && d.links) || []; render(); }).catch(function () {});
    }
    if (!lists.rigs) {
      lists.rigs = [];
      if (window.SalishRigs && window.SalishRigs.load) window.SalishRigs.load().then(function (d) { lists.rigs = (d && d.items) || []; render(); }).catch(function () {});
    }
    if (!lists.species) {
      lists.species = [];
      if (window.SalishSpecies && window.SalishSpecies.load) window.SalishSpecies.load().then(function (d) {
        var s = (d && d.species) || {};
        lists.species = Object.keys(s).map(function (k) { var g = s[k]; return { id: k, name: g.name || k, also: (g.also_called || []).join(" "), one: g.one_line || "" }; });
        render();
      }).catch(function () {});
    }
    if (!lists.stocking) {
      lists.stocking = [];
      var S = window.SalishStocking;
      if (S && S.ready) Promise.resolve(S.ready).then(function () { lists.stocking = S.recent ? S.recent(120) : []; render(); }).catch(function () {});
    }
  }

  var KIND = { launch: ["Boat launch", "launch"], pier: ["Fishing pier", "pier"], beach: ["Public beach", "beach"] };
  var AREA = { "5": "Sekiu and Pillar Point", "6": "East Juan de Fuca Strait", "7": "San Juan Islands", "8-1": "Deception Pass Hope Island Skagit Bay", "8-2": "Ports Susan and Gardner", "9": "Admiralty Inlet", "10": "Seattle-Bremerton", "11": "Tacoma-Vashon", "12": "Hood Canal", "13": "South Puget Sound" };
  function placeMore(f) {
    var p = f.properties, k = KIND[p.kind], bits = [];
    if (k) bits.push(k[0], k[1]);
    if (p.owner) bits.push(p.owner);
    if (p.marine_area) { bits.push("marine area " + p.marine_area); if (AREA[p.marine_area]) bits.push(AREA[p.marine_area]); }
    if (p.squid) bits.push("squid jigging");
    if (p.aliases && p.aliases.length) bits.push(p.aliases.join(" "));
    return bits.join(" ");
  }
  function openOfficial(url) {
    if (!/^https:\/\//i.test(url || "")) return;
    window.open(url, "_blank", "noopener");
  }
  function closeAll() {
    closeSearch(true);
    closeWelcome();
    var R = window.SalishRigs; if (R && R.isOpen && R.isOpen()) call(R.close);
  }
  function setBox(sel, on) {
    var b = document.querySelector(sel);
    if (b && b.checked !== on) { b.checked = on; b.dispatchEvent(new Event("change", { bubbles: true })); }
  }
  // Fly to a place, switch its kind on in Layers, and tap its icon so places.js opens its own card.
  function openPlace(f) {
    var m = map(), c = f.geometry.coordinates, kind = f.properties.kind;
    if (!m) return;
    setBox('input[data-place="' + kind + '"]', true);
    m.flyTo({ center: c, zoom: 14, offset: [0, phone() ? -140 : 0], duration: 900 });
    m.once("moveend", function () {
      var tries = 0;
      (function tap() {
        var p = m.project(c), layer = "pl-" + kind + "-hit";
        var hit = m.getLayer(layer) && m.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], { layers: [layer] }).filter(function (x) { return x.properties.name === f.properties.name; })[0];
        if (hit && maplibregl.MapMouseEvent) {
          var r = m.getCanvas().getBoundingClientRect();
          m.fire(new maplibregl.MapMouseEvent("click", m, new MouseEvent("click", { clientX: r.left + p.x, clientY: r.top + p.y })));
        } else if (++tries < 12) setTimeout(tap, 250);
      })();
    });
  }

  register({ name: "WDFW rules", rank: 8, search: function (q) {
    var words = norm(q).split(" ").filter(Boolean);
    function titleHit(L) {
      var t = " " + norm(L.title);
      return words.length && words.every(function (w) { return t.indexOf(" " + w) >= 0; });
    }
    return top(lists.links || [], q, function (L) { return L.title; }, function (L) { return (L.queries || []).join(" "); }, 8, function (L) { return L.queries || []; })
      .sort(function (a, b) { return (titleHit(b) - titleHit(a)) || ((b.__s || 0) - (a.__s || 0)); })
      .map(function (L) {
        return { title: L.title, sub: L.sub || "WDFW · check current rules", icon: "fish", action: function () { openOfficial(L.url); } };
      });
  } });
  register({ name: "Current stations", rank: 10, search: function (q) {
    var P = window.SalishPredictions, cur = (P && P.currents) || {};
    var list = Object.keys(cur).filter(function (id) { return cur[id].status === "ok" && cur[id].lat != null; }).map(function (id) { var s = cur[id]; s.__id = id; return s; });
    return top(list, q, function (s) { return s.spot; }, function (s) { return s.station_name + " current slack tide"; }, 8).map(function (s) {
      var st = window.SalishCurrentState && window.SalishCurrentState(s.__id), sub = "NOAA current station";
      if (st && st.phase !== "none") sub = (st.phase === "slack" ? "Slack" : st.phase === "flood" ? "Flooding" : "Ebbing") + (st.nextSlack ? " · next slack " + pt(st.nextSlack.time_utc) : "");
      return { title: s.spot, sub: sub, icon: "current", action: function () { window.SalishOpenCurrent && window.SalishOpenCurrent(s.__id); } };
    });
  } });
  register({ name: "Places", rank: 20, search: function (q) {
    return top(lists.places || [], q, function (f) { return f.properties.name; }, placeMore, 30, function (f) { return f.properties.aliases || []; }).map(function (f) {
      var p = f.properties, k = KIND[p.kind] || ["Place", "dot"];
      var sub = k[0] + (p.marine_area ? " · Marine Area " + p.marine_area : "");
      if (p.aliases && p.aliases.length && norm(q) !== norm(p.name)) sub += " · " + p.aliases[0];
      if (p.squid && /\bsquid\b/.test(norm(q))) sub += " · WDFW squid pier list";
      return { title: p.name, sub: sub, icon: k[1], action: function () { openPlace(f); } };
    });
  } });
  register({ name: "Rivers & lakes", rank: 30, search: function (q) {
    var W = window.SalishWaters, list = W && W.waters ? W.waters() : [];
    return top(list, q, function (w) { return w.name; }, function (w) { return w.type + " " + (w.region || "") + " " + (w.species || []).join(" "); }, 20).map(function (w) {
      return { title: w.name, sub: (w.type === "lake" ? "Lake" : "River") + " run calendar" + (w.region ? " · " + w.region : ""), icon: w.type === "lake" ? "lake" : "river",
        action: function () { W.openWater(w.id); } };
    });
  } });
  register({ name: "Stocked lakes", rank: 35, search: function (q) {
    var S = window.SalishStocking;
    return top(lists.stocking || [], q, function (w) { return w.name; }, function (w) { return "stocked " + (w.species || []).join(" "); }, 20).map(function (w) {
      return { title: w.name, sub: "WDFW plant " + (w.ago === 0 ? "today" : w.ago + (w.ago === 1 ? " day" : " days") + " ago") + (w.county ? " · " + w.county + " County" : ""), icon: "stock",
        action: function () { S.openWater(w.id); } };
    });
  } });
  register({ name: "Fish", rank: 40, search: function (q) {
    var S = window.SalishSpecies;
    return top(lists.species || [], q, function (s) { return s.name; }, function (s) { return s.id + " " + s.also; }, 8).map(function (s) {
      return { title: s.name, sub: s.one ? s.one.slice(0, 90) : "Fish guide", icon: "fish", action: function () { if (S) { call(function () { S.focus(s.id); }); S.open(); } } };
    });
  } });
  register({ name: "Run calendar", rank: 45, search: function (q) {
    var R = window.SalishRuns, list = R && R.runs ? R.runs() : [];
    return top(list, q, function (r) { return r.name; }, function (r) { return r.species + " " + (r.where || "") + " run"; }, 8).map(function (r) {
      return { title: r.name, sub: "Salt-water run · " + (r.where || r.species), icon: "run", action: function () { R.openRun(r.id); } };
    });
  } });
  register({ name: "Rigs & knots", rank: 50, search: function (q) {
    var R = window.SalishRigs;
    return top(lists.rigs || [], q, function (it) { return it.name; }, function (it) { return it.kind + " " + (it["for"] || []).join(" ") + " " + (it.water || []).join(" ") + " " + (it.one_line || ""); }, 20).map(function (it) {
      return { title: it.name, sub: (it.kind === "knot" ? "Knot" : "Rig") + (it.one_line ? " · " + it.one_line : ""), icon: it.kind === "knot" ? "knot" : "rig",
        action: function () { R.open({ id: it.id }); } };
    });
  } });
  register({ name: "Marine areas", rank: 15, search: function (q) {
    var T = window.SalishTap, st = T && T._store;
    if (!st || !st.maFeatures) return [];
    var list = Object.keys(st.maFeatures).map(function (area) {
      var p = st.maFeatures[area].properties || {};
      return { area: area, name: p.name || "", label: "Marine Area " + area + (p.name ? " · " + p.name : "") };
    });
    return top(list, q, function (x) { return x.label; }, function (x) { return "ma " + x.area + " marine area " + x.name; }, 8).map(function (x) {
      return { title: x.label, sub: "WDFW Marine Area · show boundary on map", icon: "dot",
        action: function () { T.goPlace("Marine Area " + x.area); } };
    });
  } });
  register({ name: "My waypoints", rank: 5, search: function (q) {
    return top(wps, q, function (w) { return w.name; }, function () { return "waypoint saved mine"; }, 10).map(function (w) {
      return { title: w.name, sub: "Saved on this device · " + ddm(w.lat, w.lon), icon: "waypoint", action: function () { showWaypoint(w.lat, w.lon, w); } };
    });
  } });
  (window.SalishSearchPending || []).forEach(register);

  // ---------- search sheet ----------
  var BASE_EX = ["Point No Point", "Lake Stevens", "Skagit River", "slip bobber", "Jefferson Head", "halibut"];
  var examples = BASE_EX.slice(), ui = null, rot = null, rotI = 0, expanded = {};
  function buildExamples() {
    var ex = [];
    providers.forEach(function (p) {
      if (Array.isArray(p.examples)) ex = ex.concat(p.examples);
      else if (/hot ?spot/i.test(p.name)) ex = ex.concat(["Shipwreck", "Possession East Bar"]);
    });
    return ex.concat(BASE_EX).filter(function (x, i, a) { return a.indexOf(x) === i; });
  }
  function openSearch(q) {
    if (window.SalishFetch) window.SalishFetch.needDetails();
    if (ui) { if (q != null) { ui.input.value = q; render(); } ui.input.focus(); return; }
    loadLists();
    examples = buildExamples();
    var el = document.createElement("div");
    el.className = "ds";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Search");
    el.innerHTML = '<div class="ds-in"><div class="ds-top"><button type="button" class="ds-back" aria-label="Close search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<label class="ds-field">' + MAG + '<span class="vh">Search places, waters, rigs and fish</span><input type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>' +
      '<div class="ds-body" aria-live="polite"></div></div>';
    document.body.appendChild(el);
    ui = { el: el, input: el.querySelector("input"), body: el.querySelector(".ds-body"), last: document.activeElement, kb: -1 };
    expanded = {};
    if (q) ui.input.value = q;
    el.querySelector(".ds-back").addEventListener("click", function () { closeSearch(); });
    ui.input.addEventListener("input", function () { if (!ui) return; ui.kb = -1; expanded = {}; render(); });
    ui.input.addEventListener("keydown", function (e) {
      var items = ui.body.querySelectorAll(".ds-item");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        ui.kb = (ui.kb + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items.forEach(function (b, i) { b.classList.toggle("kb", i === ui.kb); });
        items[ui.kb].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        var pick = items[ui.kb >= 0 ? ui.kb : 0];
        if (pick) { e.preventDefault(); pick.click(); }
      }
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); closeSearch(); } });
    el.addEventListener("click", function (e) {
      var c = e.target.closest("[data-q]");
      if (c) { ui.input.value = c.getAttribute("data-q"); expanded = {}; render(); ui.input.focus(); return; }
      var go = e.target.closest("[data-go]");
      if (go) { var fn = GO[go.getAttribute("data-go")]; closeSearch(true); if (fn) call(fn); return; }
      var more = e.target.closest("[data-more]");
      if (more) { expanded[more.getAttribute("data-more")] = 1; render(); }
    });
    render();
    rotate();
    requestAnimationFrame(function () { el.classList.add("show"); ui && ui.input.focus(); });
    brandState(true);
  }
  function rotate() {
    clearInterval(rot);
    var set = function () { if (ui) ui.input.placeholder = "Try: " + examples[rotI % examples.length]; };
    set();
    rot = setInterval(function () { if (!ui) return clearInterval(rot); if (!ui.input.value) { rotI++; set(); } }, 2400);
  }
  function closeSearch(quiet) {
    if (!ui) return;
    var u = ui; ui = null;
    clearInterval(rot);
    u.el.classList.remove("show");
    setTimeout(function () { u.el.remove(); }, 220);
    brandState(false);
    if (!quiet && u.last && u.last.focus) u.last.focus();
  }
  // Browse shortcuts shown with an empty query: one tap into each big feature.
  var GO = {
    runs: function () { window.SalishRuns && window.SalishRuns.open(); },
    waters: function () { window.SalishWaters && window.SalishWaters.open(); },
    rigs: function () { window.SalishRigs && window.SalishRigs.open(); },
    fish: function () { window.SalishSpecies && window.SalishSpecies.open(); },
    stocked: function () { window.SalishStocking && window.SalishStocking.open(); },
    reports: function () { window.SalishReports && window.SalishReports.open(); },
    welcome: function () { openWelcome(); }
  };
  function chips(list) { return '<div class="ds-chips">' + list.map(function (x) { return '<button type="button" class="ds-chip" data-q="' + esc(x) + '">' + esc(x) + "</button>"; }).join("") + "</div>"; }
  function render() {
    if (!ui) return;
    var q = ui.input.value.trim(), h = "";
    if (!q) {
      h += '<p class="ds-lede">Places, current stations, rivers and lakes, stocked lakes, fish, runs, rigs and knots.</p>';
      h += '<h3 class="ds-h">Try</h3>' + chips(examples.slice(0, 8));
      var go = [["runs", "Run calendar", "run", window.SalishRuns], ["waters", "Rivers & Lakes calendars", "river", window.SalishWaters], ["stocked", "Stocked this week", "stock", window.SalishStocking],
        ["reports", "Latest catch reports", "fish", window.SalishReports], ["rigs", "Rigs & knots", "rig", window.SalishRigs], ["welcome", "Why anglers switch", "hotspot", true]].filter(function (g) { return g[3]; });
      h += '<h3 class="ds-h">Browse</h3><ul class="ds-list">' + go.map(function (g) {
        return '<li><button type="button" class="ds-item" data-go="' + g[0] + '"><span class="ds-ic">' + iconSVG(g[2]) + '</span><span class="ds-tx"><b>' + esc(g[1]) + "</b></span></button></li>";
      }).join("") + "</ul>";
      h += '<p class="ds-fine">Tip: long-press the water (right-click on a computer) to save a private waypoint.</p>';
      ui.body.innerHTML = h;
      ui.acts = [];
      return;
    }
    var acts = [], any = false;
    providers.forEach(function (p, pi) {
      var res = [];
      try { res = p.search(q) || []; } catch (e) { res = []; }
      res = res.filter(function (r) { return r && r.title && typeof r.action === "function"; });
      if (!res.length) return;
      any = true;
      var key = String(pi), show = expanded[key] ? res : res.slice(0, 5);
      h += '<h3 class="ds-h">' + esc(p.name) + '</h3><ul class="ds-list">' + show.map(function (r) {
        acts.push(r.action);
        return '<li><button type="button" class="ds-item" data-a="' + (acts.length - 1) + '"><span class="ds-ic">' + iconSVG(r.icon) + '</span><span class="ds-tx"><b>' + hilite(r.title, q) + "</b>" +
          (r.sub ? "<small>" + esc(r.sub) + "</small>" : "") + "</span></button></li>";
      }).join("") + (res.length > show.length ? '<li><button type="button" class="ds-more" data-more="' + key + '">Show all ' + res.length + "</button></li>" : "") + "</ul>";
    });
    if (!any) h = '<p class="ds-none">No match for “' + esc(q) + '”.</p><h3 class="ds-h">Try</h3>' + chips(examples.slice(0, 8));
    ui.body.innerHTML = h;
    ui.acts = acts;
    ui.body.querySelectorAll("[data-a]").forEach(function (b) {
      b.addEventListener("click", function () { var fn = acts[+b.getAttribute("data-a")]; closeSearch(true); call(fn); });
    });
  }

  // Brand pill = search button.
  var brand = null;
  function brandState(open) { if (brand) brand.setAttribute("aria-expanded", String(!!open)); }
  function wireBrand() {
    brand = document.querySelector(".bar .brand");
    if (!brand || brand.classList.contains("ds-open")) return;
    brand.classList.add("ds-open");
    brand.setAttribute("role", "button");
    brand.setAttribute("tabindex", "0");
    brand.setAttribute("aria-label", "Search places, waters, rigs and fish");
    brand.setAttribute("aria-haspopup", "dialog");
    brand.setAttribute("aria-expanded", "false");
    var mag = document.createElement("span");
    mag.className = "ds-mag";
    mag.innerHTML = MAG;
    brand.appendChild(mag);
    brand.addEventListener("click", function () { openSearch(); });
    brand.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSearch(); } });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "/" || ui || e.metaKey || e.ctrlKey || e.altKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault(); openSearch();
    });
  }

  // ---------- "Why anglers switch" drawer ----------
  var dw = null;
  function previewCurrent() {
    var P = window.SalishPredictions, st = P && P.currents && P.currents.PUG1509, now = NOW();
    var W = 300, H = 120, mid = 64, pts = [];
    if (st && st.series_kt && st.series_kt.length > 3) {
      st.series_kt.forEach(function (p) { var t = Date.parse(p[0]); if (t >= now - 3 * HOUR && t <= now + 12 * HOUR) pts.push([t, p[1]]); });
    }
    var path = "", nowXY = null;
    if (pts.length > 3) {
      var max = Math.max(0.5, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
      var x = function (t) { return 16 + (t - (now - 3 * HOUR)) / (15 * HOUR) * (W - 32); }, y = function (v) { return mid - v / max * 38; };
      path = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
      var nv = null;
      for (var i = 1; i < pts.length; i++) if (pts[i - 1][0] <= now && pts[i][0] >= now) nv = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (now - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
      if (nv != null) nowXY = [x(now), y(nv)];
    } else {
      for (var k = 0; k <= 30; k++) path += (k ? "L" : "M") + (16 + k * (W - 32) / 30).toFixed(1) + " " + (mid - Math.sin(k / 30 * Math.PI * 2.2) * 34).toFixed(1);
      nowXY = [16 + 6 * (W - 32) / 30, mid - Math.sin(6 / 30 * Math.PI * 2.2) * 34];
    }
    return '<svg viewBox="0 0 ' + W + " " + H + '" aria-hidden="true"><text x="16" y="20" fill="#AEB9C5" font-size="12" font-weight="700" letter-spacing="1">FLOOD</text><text x="16" y="112" fill="#AEB9C5" font-size="12" font-weight="700" letter-spacing="1">EBB</text>' +
      '<line x1="16" x2="' + (W - 16) + '" y1="' + mid + '" y2="' + mid + '" stroke="#5FB3A3" stroke-width="1.5" stroke-dasharray="3 4"/>' +
      '<path d="' + path + '" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
      (nowXY ? '<line x1="' + nowXY[0].toFixed(1) + '" x2="' + nowXY[0].toFixed(1) + '" y1="18" y2="110" stroke="rgba(255,255,255,.25)"/><circle cx="' + nowXY[0].toFixed(1) + '" cy="' + nowXY[1].toFixed(1) + '" r="5.5" fill="#F2B35B" stroke="#0F141A" stroke-width="2"/>' : "") + "</svg>";
  }
  function previewDepth() {
    var cols = ["#d6ecf7", "#b9dcef", "#9ccbe6", "#7fb9dc", "#6aa6cf", "#5a92bf", "#4b7fae", "#3e6c9b"], y = [14, 25, 36, 47, 58, 72, 86, 102, 118], s = "";
    for (var i = 0; i < 8; i++) s += '<rect x="0" y="' + y[i] + '" width="300" height="' + (y[i + 1] - y[i]) + '" fill="' + (i === 3 ? "#00d1c1" : cols[i]) + '" opacity="' + (i === 3 ? 0.5 : 0.16) + '"/>';
    var lab = ["0", "30", "60", "90", "120", "200", "300", "400+"];
    for (var j = 0; j < 8; j++) s += '<text x="294" y="' + (y[j] + 11) + '" text-anchor="end" fill="' + (j === 3 ? "#9FD3C7" : "#AEB9C5") + '" font-size="12" font-weight="700">' + lab[j] + " ft</text>";
    return '<svg viewBox="0 0 300 120" aria-hidden="true">' + s +
      '<path d="M0 16 C40 18 60 40 90 56 S140 104 170 100 S220 60 250 52 L250 120 L0 120 Z" fill="#0F141A" opacity=".0"/>' +
      '<path d="M0 16 C40 18 60 40 90 56 S140 104 170 100 S220 62 250 56" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>' +
      '<line x1="0" x2="300" y1="14" y2="14" stroke="#5FB3A3" stroke-width="2"/><circle cx="112" cy="74" r="5" fill="#F2B35B" stroke="#0F141A" stroke-width="2"/></svg>';
  }
  function previewLanes() {
    var lanes = [[1, 5, 0.9], [6, 9, 0.6], [8, 11, 1], [0, 3, 0.4]], s = "";
    for (var m = 0; m < 12; m++) s += '<text x="' + (22 + m * 22.5) + '" y="16" text-anchor="middle" fill="#AEB9C5" font-size="12" font-weight="700">' + "JFMAMJJASOND".charAt(m) + "</text>";
    lanes.forEach(function (l, i) {
      var yy = 28 + i * 22;
      s += '<rect x="12" y="' + yy + '" width="276" height="14" rx="7" fill="rgba(255,255,255,.05)"/><rect x="' + (12 + l[0] * 22.5) + '" y="' + yy + '" width="' + ((l[1] - l[0] + 1) * 22.5) + '" height="14" rx="7" fill="#5FB3A3" opacity="' + l[2] + '"/>';
    });
    var mo = new Date(NOW()).getMonth(), tx = 22 + mo * 22.5;
    return '<svg viewBox="0 0 300 120" aria-hidden="true">' + s + '<line x1="' + tx + '" x2="' + tx + '" y1="22" y2="116" stroke="#F2B35B" stroke-width="2"/></svg>';
  }
  function previewPhone() {
    return '<svg viewBox="0 0 300 120" aria-hidden="true"><rect x="118" y="10" width="64" height="104" rx="12" fill="none" stroke="#fff" stroke-width="2"/>' +
      '<path d="M126 62c8-6 16-6 24 0s16 6 24 0" fill="none" stroke="#5FB3A3" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M150 50s-8-8-8-14a8 8 0 0 1 16 0c0 6-8 14-8 14Z" fill="#F2B35B"/><circle cx="150" cy="36" r="3" fill="#0F141A"/>' +
      '<path d="M204 54h40m-10-10 10 10-10 10" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><text x="224" y="84" text-anchor="middle" fill="#AEB9C5" font-size="12" font-weight="700">GPX</text>' +
      '<text x="70" y="64" text-anchor="middle" fill="#AEB9C5" font-size="12" font-weight="700">NO LOGIN</text></svg>';
  }
  function previewReports() {
    var b = [44, 70, 30, 86, 58], s = "";
    b.forEach(function (h, i) { s += '<rect x="' + (52 + i * 44) + '" y="' + (108 - h) + '" width="26" height="' + h + '" rx="6" fill="' + (i === 3 ? "#F2B35B" : "rgba(255,255,255,.85)") + '"/>'; });
    return '<svg viewBox="0 0 300 120" aria-hidden="true"><line x1="40" x2="270" y1="110" y2="110" stroke="#5FB3A3" stroke-width="2"/>' + s + "</svg>";
  }
  function countText(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function cards() {
    var P = window.SalishPredictions, nSt = P && P.currents ? Object.keys(P.currents).filter(function (k) { return P.currents[k].status === "ok"; }).length : 0;
    var live = "", st = window.SalishCurrentState && window.SalishCurrentState("PUG1509");
    if (st && st.phase !== "none") live = "Jefferson Head now: <b>" + (st.phase === "slack" ? "slack" : st.phase === "flood" ? "flooding" : "ebbing") + "</b>" + (st.nextSlack ? " · next slack " + esc(pt(st.nextSlack.time_utc)) : "");
    var nRuns = window.SalishRuns && window.SalishRuns.runs ? window.SalishRuns.runs().length : 0;
    var nWaters = window.SalishWaters && window.SalishWaters.waters ? window.SalishWaters.waters().length : 0;
    var nRigs = (lists.rigs && lists.rigs.length) || 0;
    var H = window.SalishHotspots, out = [];
    out.push({ t: "Slack and current, right now", p: "NOAA predictions for " + (nSt || "12") + " current stations: which way it runs, how hard, the next slack and the hour either side of it.", live: live, pv: previewCurrent(),
      go: function () { window.SalishOpenCurrent && window.SalishOpenCurrent("PUG1509"); } });
    out.push({ t: "Depth bands on NOAA survey data", p: "Eight bands from 0 to 400+ ft from NOAA BlueTopo surveys, cut to the chart shoreline: Puget Sound, Admiralty Inlet, the Strait and the San Juans. Switch it on and the glow follows the fish you pick.", pv: previewDepth(),
      go: function () { setBox('input[data-layer="bands"]', true); var m = map(); if (m) m.flyTo({ center: [-122.45, 47.80], zoom: 11, duration: 1000 }); } });
    if (H) {
      out.push({ t: "Hotspots and local hole dossiers", p: "Local holes under the names anglers use, each with its own dossier card. Search them by nickname.", pv: previewHot(),
        go: function () { if (typeof H.open === "function") H.open(); else if (typeof H.show === "function") H.show(true); else openSearch(""); } });
    } else {
      out.push({ t: "Catch reports from WDFW", p: "WDFW creel checks from the last 60 days: fish per angler by ramp, marine area and species.", pv: previewReports(),
        go: function () { window.SalishReports && window.SalishReports.open(); } });
    }
    out.push({ t: "Salt, rivers, lakes and stocking", p: (nRuns ? countText(nRuns, "salt-water run", "salt-water runs") : "Salt-water runs") + " on the Run Calendar, " + (nWaters ? nWaters + " river and lake calendars" : "river and lake calendars") + ", and WDFW lake plants from the last 120 days.", pv: previewLanes(),
      go: function () { window.SalishRuns && window.SalishRuns.open(); } });
    out.push({ t: "Rigs and knots, drawn step by step", p: (nRigs ? nRigs + " knots and rigs" : "Knots and rigs") + ", each a labeled drawing with a step-by-step carousel and sources.", img: "./rigs/palomar.svg",
      go: function () { window.SalishRigs && window.SalishRigs.open({ tab: "knots" }); } });
    out.push({ t: "Free, no login, private", p: "No account, no ads. Long-press the water to save a waypoint: it stays on this device, and Send to my boat gives you a GPX file.", pv: previewPhone(),
      go: function () { var m = map(); if (m) { var c = m.getCenter(); showWaypoint(c.lat, c.lng); } } });
    return out;
  }
  function previewHot() {
    return '<svg viewBox="0 0 300 120" aria-hidden="true"><path d="M20 90c40-30 80-40 130-30s90 0 130-20" fill="none" stroke="#5FB3A3" stroke-width="2"/>' +
      '<circle cx="110" cy="62" r="7" fill="none" stroke="#fff" stroke-width="2"/><circle cx="110" cy="62" r="2.5" fill="#fff"/><circle cx="196" cy="54" r="7" fill="none" stroke="#fff" stroke-width="2"/><circle cx="196" cy="54" r="3" fill="#F2B35B"/>' +
      '<rect x="160" y="14" width="112" height="28" rx="8" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.2)"/><text x="216" y="32" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">DOSSIER</text></svg>';
  }
  function openWelcome() {
    if (dw) return;
    lsSet(WELCOME_KEY, "1");
    var list = cards();
    var el = document.createElement("div");
    el.className = "dw";
    el.innerHTML = '<div class="dw-in" role="dialog" aria-modal="true" aria-labelledby="dwT"><div class="dw-head"><div><h2 id="dwT">Why anglers switch</h2><p>What SalishTides does today. Tap Show me on any card.</p></div><button type="button" class="dw-x" aria-label="Close">×</button></div>' +
      '<div class="dw-rail">' + list.map(function (c, i) {
        return '<article class="dw-card"><div class="dw-pv">' + (c.img ? '<img src="' + esc(c.img) + '" alt="" loading="lazy">' : c.pv) + '</div><div class="dw-cb"><span class="dw-n">' + (i + 1) + " OF " + list.length + "</span><h3>" + esc(c.t) + "</h3><p>" + esc(c.p) + "</p>" +
          (c.live ? '<p class="dw-live">' + c.live + "</p>" : "") + '<button type="button" class="dw-go" data-i="' + i + '">Show me</button></div></article>';
      }).join("") + '</div><div class="dw-foot"><div class="dw-dots" aria-hidden="true">' + list.map(function (c, i) { return "<i" + (i ? "" : ' class="on"') + "></i>"; }).join("") + '</div><button type="button" class="dw-ok">Got it</button></div></div>';
    document.body.appendChild(el);
    dw = { el: el, last: document.activeElement };
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".dw-x,.dw-ok")) return closeWelcome();
      var g = e.target.closest(".dw-go");
      if (g) { var fn = list[+g.getAttribute("data-i")].go; closeWelcome(true); closePanels(); call(fn); }
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); closeWelcome(); } });
    var rail = el.querySelector(".dw-rail"), dots = el.querySelectorAll(".dw-dots i");
    rail.addEventListener("scroll", function () {
      var c = rail.querySelector(".dw-card"), w = c ? c.offsetWidth + 12 : 1, i = Math.round(rail.scrollLeft / w);
      dots.forEach(function (d, k) { d.classList.toggle("on", k === Math.min(i, dots.length - 1)); });
    }, { passive: true });
    requestAnimationFrame(function () { el.classList.add("show"); var b = el.querySelector(".dw-x"); if (b) b.focus({ preventScroll: true }); });
  }
  function closeWelcome(quiet) {
    if (!dw) return;
    var d = dw; dw = null;
    d.el.classList.remove("show");
    setTimeout(function () { d.el.remove(); }, 240);
    if (!quiet && d.last && d.last.focus) d.last.focus({ preventScroll: true });
    hideWelcomePill();
  }
  function hideWelcomePill() {
    var p = document.getElementById("welcomePill");
    if (p) p.remove();
  }
  function showWelcomePill() {
    if (document.getElementById("welcomePill") || lsGet(WELCOME_KEY)) return;
    var b = document.createElement("button");
    b.type = "button";
    b.id = "welcomePill";
    b.className = "welcome-pill";
    b.textContent = "New here? 6 things ▸";
    b.setAttribute("aria-label", "New here? 6 things");
    b.addEventListener("click", function () { openWelcome(); });
    document.body.appendChild(b);
  }

  // ---------- Layers panel: About button + My waypoints toggle ----------
  function wirePanel() {
    var panel = document.getElementById("layers");
    if (!panel || panel.querySelector(".dl-about")) return;
    var h2 = panel.querySelector("h2");
    if (h2) {
      var head = document.createElement("div");
      head.className = "dl-head";
      h2.parentNode.insertBefore(head, h2);
      head.appendChild(h2);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dl-about";
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>About';
      b.setAttribute("aria-label", "About SalishTides: why anglers switch");
      b.addEventListener("click", function () { closePanels(); openWelcome(); hideWelcomePill(); });
      head.appendChild(b);
    }
    var places = panel.querySelector('input[data-place="beach"]');
    var after = places && places.closest("label");
    if (after) {
      var lab = document.createElement("label");
      lab.innerHTML = '<input type="checkbox" id="wpLayer" checked> My waypoints <span class="wp-n" style="color:var(--muted);font-size:13px"></span>';
      after.parentNode.insertBefore(lab, after.nextSibling);
      lab.querySelector("input").addEventListener("change", function (e) { pinsVisible(e.target.checked); emptySoon(); });
      countWp();
    }
  }

  // ---------- floating panels close when the user goes back to the map ----------
  function closePanels() {
    var lb = document.getElementById("layersBtn"), lp = document.getElementById("layers");
    if (lb && lp && !lp.hidden) lb.click();
    var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
    if (ws && wp && !wp.hidden) ws.click();
  }

  // ---------- private waypoints ----------
  var wps = (function () { try { var a = JSON.parse(lsGet(WP_KEY) || "[]"); return Array.isArray(a) ? a.filter(function (w) { return w && isFinite(w.lat) && isFinite(w.lon); }) : []; } catch (e) { return []; } })();
  var pins = {}, tempPin = null, pinsOn = true;
  function saveWps() { lsSet(WP_KEY, JSON.stringify(wps)); countWp(); }
  function countWp() { var n = document.querySelector("#layers .wp-n"); if (n) n.textContent = wps.length ? "(" + wps.length + ")" : ""; }
  function ddm1(v, pos, neg) {
    var a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
    return d + "° " + m.toFixed(3) + "′ " + (v >= 0 ? pos : neg);
  }
  function ddm(lat, lon) { return ddm1(lat, "N", "S") + " · " + ddm1(lon, "E", "W"); }
  function nm(lat1, lon1, lat2, lon2) {
    var k = Math.PI / 180, x = (lon2 - lon1) * k * Math.cos((lat1 + lat2) / 2 * k), y = (lat2 - lat1) * k;
    return Math.sqrt(x * x + y * y) * 6371000 / 1852;
  }
  function inRing(pt, ring) {
    var x = pt[0], y = pt[1], c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c;
    }
    return c;
  }
  function inPoly(pt, g) {
    var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return polys.some(function (p) { return inRing(pt, p[0]) && !p.slice(1).some(function (h) { return inRing(pt, h); }); });
  }
  // Depth band at a point, from the depth layer's loaded tiles (depth.js). null = unknown here.
  function bandAt(lat, lon) {
    var m = map();
    if (!m || !m.getSource("depth")) return null;
    var f = null;
    try {
      if (m.getLayer("bands") && m.getLayoutProperty("bands", "visibility") !== "none") {
        f = m.queryRenderedFeatures(m.project([lon, lat]), { layers: ["bands"] })[0] || null;
      }
      if (!f) f = m.querySourceFeatures("depth", { sourceLayer: "bands" }).filter(function (x) { return inPoly([lon, lat], x.geometry); })[0] || null;
    } catch (e) { return null; }
    if (!f) return null;
    var lo = f.properties.min_ft, hi = f.properties.max_ft;
    return { lo: lo, hi: hi, text: hi >= 9999 ? "Deeper than " + lo + " ft" : lo + "–" + hi + " ft" };
  }
  function nearestStation(lat, lon) {
    var P = window.SalishPredictions, cur = (P && P.currents) || {}, best = null;
    Object.keys(cur).forEach(function (id) {
      var s = cur[id];
      if (s.status !== "ok" || s.lat == null) return;
      var d = nm(lat, lon, s.lat, s.lon);
      if (!best || d < best.d) best = { id: id, s: s, d: d };
    });
    return best;
  }
  function depthBox(lat, lon) {
    var b = bandAt(lat, lon), on = document.querySelector('input[data-layer="bands"]');
    if (b) return '<div class="wp-depth"><b>' + esc(b.text) + "</b> below MLLW<small>Depth band from NOAA BlueTopo survey data on an 8 m grid. Edges are good to about ±1 ft (±2 ft in Admiralty Inlet and the eastern Strait, where no tide station ties MLLW to NAVD88; more in deep water). Planning only; check the NOAA chart soundings too.</small></div>";
    var covered = (lat >= 47.25 && lat <= 48.2 && lon >= -122.8 && lon <= -122.25) || (lat >= 47.95 && lat <= 48.85 && lon >= -124.8 && lon <= -122.2);
    return '<div class="wp-depth">' + (covered && on && !on.checked ? "Depth band not loaded" : "No depth band here") +
      "<small>" + (covered ? "Read the NOAA chart soundings (feet below MLLW)." : "The survey bands cover US waters of Puget Sound, the Strait and the San Juans; read the NOAA chart soundings here.") + "</small>" +
      (covered && on && !on.checked ? '<button type="button" class="wp-bands">Show depth bands</button>' : "") + "</div>";
  }
  function wpHTML(lat, lon, saved) {
    var near = nearestStation(lat, lon), cur = "";
    if (near) {
      var st = window.SalishCurrentState && window.SalishCurrentState(near.id);
      cur = '<div class="sub">Nearest current station: ' + esc(near.s.spot) + ", " + near.d.toFixed(1) + " nm" +
        (st && st.nextSlack ? " · next slack " + esc(pt(st.nextSlack.time_utc)) + " (" + esc(st.nextSlack.label) + ")" : "") + "</div>";
    }
    var name = saved ? saved.name : "Waypoint " + (wps.length + 1);
    return '<div class="wp-top"><button class="x" aria-label="Close">×</button><span class="chip wp">' + (saved ? "MY WAYPOINT" : "DROPPED PIN") + "</span><h3>" + esc(name) + "</h3></div>" +
      '<div class="body"><div class="sub wp-coord">' + esc(ddm(lat, lon)) + "</div>" + cur + '<div class="wp-dbox">' + depthBox(lat, lon) + "</div>" +
      '<label class="wp-name">Name<input type="text" maxlength="40" value="' + esc(name) + '"></label>' +
      '<div class="wp-acts">' + (saved ? "" : '<button type="button" class="go wp-save">Save on this device</button>') +
      '<button type="button" class="wp-gpx' + (saved ? " go" : "") + '">Send to my boat (GPX)</button>' + (saved ? '<button type="button" class="del wp-del">Delete</button>' : "") + "</div>" +
      '<p class="wp-ok" hidden></p>' +
      '<p class="src">Private: kept only in this browser, never uploaded or shared. The GPX file is for planning only, not navigation; check it against your chart plotter.</p></div>';
  }
  function flash(card, text) {
    var ok = card.querySelector(".wp-ok");
    if (!ok) return;
    ok.textContent = "✓ " + text;
    ok.hidden = false; ok.classList.remove("gone");
    clearTimeout(ok._t);
    ok._t = setTimeout(function () { ok.classList.add("gone"); setTimeout(function () { ok.hidden = true; }, 400); }, 2200);
  }
  function gpx(w) {
    var x = function (s) { return String(s).replace(/[<>&"']/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]; }); };
    var t = new Date().toISOString(), b = bandAt(w.lat, w.lon);
    var desc = (b ? "Depth band " + b.text + " below MLLW (NOAA BlueTopo). " : "") + "From SalishTides. Planning only, not navigation.";
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      "  <metadata><name>" + x(w.name) + "</name><desc>Planning only, not navigation.</desc><time>" + t + "</time></metadata>\n" +
      '  <wpt lat="' + w.lat.toFixed(6) + '" lon="' + w.lon.toFixed(6) + '">\n    <time>' + t + "</time>\n    <name>" + x(w.name) + "</name>\n    <desc>" + x(desc) + "</desc>\n    <sym>Fishing Area</sym>\n  </wpt>\n</gpx>\n";
    var blob = new Blob([doc], { type: "application/gpx+xml" }), url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = (w.name.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-") || "waypoint") + ".gpx";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function addPin(w) {
    var m = map();
    if (!m || pins[w.id]) return;
    var el = document.createElement("button");
    el.type = "button";
    el.className = "wp-pin";
    el.setAttribute("aria-label", "My waypoint: " + w.name);
    el.addEventListener("click", function (e) { e.stopPropagation(); showWaypoint(w.lat, w.lon, w); });
    pins[w.id] = new maplibregl.Marker({ element: el }).setLngLat([w.lon, w.lat]).addTo(m);
    if (!pinsOn) el.style.display = "none";
  }
  function pinsVisible(on) { pinsOn = on; Object.keys(pins).forEach(function (k) { pins[k].getElement().style.display = on ? "" : "none"; }); }
  function clearTemp() { if (tempPin) { tempPin.remove(); tempPin = null; } }
  function showWaypoint(lat, lon, saved) {
    if (!window.SalishOpenCard) return;
    closeAll();
    window.SalishOpenCard(wpHTML(lat, lon, saved), [lon, lat]);
    var card = document.getElementById("card");
    if (!card) return;
    // A faint ring marks the pressed spot while its sheet is open; nothing stays after it closes.
    clearTemp();
    if (!saved && map()) {
      var r = document.createElement("div"); r.className = "wp-pin temp"; r.setAttribute("aria-hidden", "true");
      tempPin = new maplibregl.Marker({ element: r }).setLngLat([lon, lat]).addTo(map());
    }
    var input = card.querySelector(".wp-name input"), h3 = card.querySelector(".wp-top h3"), cur = saved || null;
    function nameNow() { return (input && input.value.trim()) || (cur ? cur.name : "Waypoint"); }
    if (input) input.addEventListener("input", function () {
      if (h3) h3.textContent = nameNow();
      if (cur) { cur.name = nameNow(); saveWps(); var p = pins[cur.id]; if (p) p.getElement().setAttribute("aria-label", "My waypoint: " + cur.name); }
    });
    var body = card.querySelector(".body");
    if (body) body.addEventListener("click", function (e) { // .body is rebuilt with each card, so no stale listeners
      if (e.target.closest(".wp-save")) {
        cur = { id: "w" + Date.now().toString(36), name: nameNow(), lat: +lat.toFixed(6), lon: +lon.toFixed(6), t: new Date().toISOString() };
        wps.push(cur); saveWps(); clearTemp(); addPin(cur);
        e.target.closest(".wp-save").remove();
        card.querySelector(".wp-top .chip").textContent = "MY WAYPOINT";
        flash(card, "Saved on this device");
      } else if (e.target.closest(".wp-gpx")) {
        gpx({ name: nameNow(), lat: lat, lon: lon });
        flash(card, "GPX file ready: open it in your plotter's app or copy it to its card");
      } else if (e.target.closest(".wp-del") && cur) {
        wps = wps.filter(function (w) { return w.id !== cur.id; }); saveWps();
        if (pins[cur.id]) { pins[cur.id].remove(); delete pins[cur.id]; }
        if (window.SalishCloseCard) window.SalishCloseCard();
      } else if (e.target.closest(".wp-bands")) {
        setBox('input[data-layer="bands"]', true);
        var m = map(), box = card.querySelector(".wp-dbox");
        if (m && box) m.once("idle", function () { box.innerHTML = depthBox(lat, lon); });
      }
    });
  }
  // Clean up the temporary ring whenever the shared card closes or shows something else.
  function watchCard() {
    var card = document.getElementById("card");
    if (!card || !window.MutationObserver) return;
    new MutationObserver(function () { if (tempPin && (card.hidden || !card.querySelector(".wp-top"))) clearTemp(); emptySoon(); })
      .observe(card, { attributes: true, attributeFilter: ["hidden"], childList: true });
  }
  function wireLongPress(m) {
    var c = m.getCanvasContainer(), lp = null, lastFire = 0;
    function fire(lngLat) {
      if (Date.now() - lastFire < 900) return;
      lastFire = Date.now();
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* not allowed */ } }
      showWaypoint(lngLat.lat, lngLat.lng);
    }
    function cancel() { if (lp) { clearTimeout(lp.timer); lp = null; } }
    c.addEventListener("touchstart", function (e) {
      cancel();
      if (e.touches.length !== 1 || (e.target.closest && e.target.closest(".maplibregl-marker"))) return;
      var t = e.touches[0], r = c.getBoundingClientRect();
      lp = { x: t.clientX, y: t.clientY, fired: false };
      lp.timer = setTimeout(function () {
        if (!lp) return;
        lp.fired = true;
        lp.ll = m.unproject([lp.x - r.left, lp.y - r.top]);
      }, 550);
    }, { passive: true });
    c.addEventListener("touchmove", function (e) {
      if (!lp) return;
      var t = e.touches[0];
      if (e.touches.length !== 1 || Math.abs(t.clientX - lp.x) > 10 || Math.abs(t.clientY - lp.y) > 10) cancel();
    }, { passive: true });
    c.addEventListener("touchend", function (e) {
      if (!lp) return;
      var done = lp; cancel();
      if (done.fired) { e.preventDefault(); setTimeout(function () { fire(done.ll); }, 60); } // no ghost click closing the sheet
    }, { passive: false });
    c.addEventListener("touchcancel", cancel, { passive: true });
    m.on("contextmenu", function (e) {
      if (e.originalEvent) e.originalEvent.preventDefault();
      if (e.originalEvent && e.originalEvent.target && e.originalEvent.target.closest && e.originalEvent.target.closest(".maplibregl-marker")) return;
      // Touch long-press may also send contextmenu: the touch path handles it.
      if (lp && lp.fired) return;
      fire(e.lngLat);
    });
  }

  // ---------- empty states (one line in the sheet, never on the map) ----------
  var hint = null, emptyT = null;
  function emptySoon() { clearTimeout(emptyT); emptyT = setTimeout(checkEmpty, 350); }
  function overlayToggles() {
    return Array.prototype.slice.call(document.querySelectorAll('#layers input[type="checkbox"]')).filter(function (b) {
      var l = b.getAttribute("data-layer");
      return !(l === "chart" || l === "bands" || l === "depth" || b.id === "spNow");
    });
  }
  function inView() {
    var m = map();
    if (!m) return -1;
    var r = m.getContainer().getBoundingClientRect(), n = 0;
    document.querySelectorAll(".maplibregl-marker").forEach(function (el) {
      if (el.classList.contains("temp") || el.style.display === "none" || getComputedStyle(el).display === "none") return;
      var b = el.getBoundingClientRect();
      if (b.width && b.right > r.left && b.left < r.right && b.bottom > r.top + 56 && b.top < r.bottom) n++;
    });
    var tl = (window.SalishTapLayers || []).filter(function (l) { return m.getLayer(l) && m.getLayoutProperty(l, "visibility") !== "none"; });
    if (tl.length) { try { n += m.queryRenderedFeatures({ layers: tl }).length; } catch (e) { /* style busy */ } }
    return n;
  }
  function pickNames() {
    var S = window.SalishSpecies, ids = S && S.selectedList ? S.selectedList() : [];
    var names = { chinook: "Chinook", coho: "Coho", pink: "Pink", chum: "Chum", sockeye: "Sockeye", halibut: "Halibut", lingcod: "Lingcod" };
    return ids.map(function (id) { return { id: id, name: names[id] || id, range: S.depthRange ? S.depthRange(id) : null }; });
  }
  function checkEmpty() {
    var sheet = document.getElementById("sheet"), head = sheet && sheet.querySelector(".sheet-head");
    if (!head) return;
    if (!hint) {
      hint = document.createElement("div");
      hint.className = "de";
      hint.hidden = true;
      hint.setAttribute("role", "status");
      head.parentNode.insertBefore(hint, head.nextSibling);
      hint.addEventListener("click", function (e) {
        var b = e.target.closest("[data-do]");
        if (!b) return;
        var d = b.getAttribute("data-do"), m = map();
        if (d === "currents") setBox('input[data-layer="currents"]', true);
        else if (d === "bands") setBox('input[data-layer="bands"]', true);
        else if (d === "zoom" && m) m.easeTo({ zoom: Math.max(7.5, m.getZoom() - 1.5), duration: 600 });
        else if (d === "home" && m) m.flyTo({ center: [-122.48, 47.78], zoom: 9.2, duration: 900 });
        else if (d === "search") openSearch();
        emptySoon();
      });
    }
    var card = document.getElementById("card");
    var n = inView(), on = overlayToggles().filter(function (b) { return b.checked; });
    var html = "";
    if (n === 0 && (!card || card.hidden)) {
      var picks = pickNames(), bands = document.querySelector('input[data-layer="bands"]'), m = map();
      var home = m && (m.getZoom() < 7.5 || nm(m.getCenter().lat, m.getCenter().lng, 47.78, -122.48) > 60);
      if (!on.length) html = "<span>The map is clear. Turn on currents for slack times.</span><button type=\"button\" data-do=\"currents\">Turn on currents</button>";
      else if (picks.length && bands && !bands.checked && picks[0].range && !home) html = "<span>Nothing marked here. See " + esc(picks[0].name) + " water (" + picks[0].range[0] + "–" + picks[0].range[1] + " ft) on the depth bands.</span><button type=\"button\" data-do=\"bands\">Show depth bands</button>";
      else if (home) html = "<span>Nothing marked out here.</span><button type=\"button\" data-do=\"home\">Back to Puget Sound</button>";
      else html = "<span>Nothing marked in this view.</span><button type=\"button\" data-do=\"zoom\">Zoom out</button><button type=\"button\" data-do=\"search\">Search</button>";
    }
    if (html) { if (hint.innerHTML !== html) hint.innerHTML = html; hint.hidden = false; }
    else hint.hidden = true;
  }

  // ---------- declutter ----------
  function restyleMarkers(m) {
    // Small monochrome glyphs for launches/piers/beaches (places.js draws them in color).
    function icon(kind) {
      var r = 2, s = 30 * r, c = document.createElement("canvas");
      c.width = c.height = s;
      var g = c.getContext("2d");
      g.fillStyle = "rgba(17,23,30,.88)"; g.strokeStyle = "rgba(255,255,255,.9)"; g.lineWidth = 1.5 * r;
      g.beginPath(); g.arc(s / 2, s / 2, 11 * r, 0, Math.PI * 2); g.fill(); g.stroke();
      g.save(); g.translate(s / 2, s / 2); g.scale(r * 0.8, r * 0.8);
      g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineWidth = 2; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath();
      if (kind === "launch") { g.moveTo(-8, 1); g.lineTo(8, 1); g.lineTo(5, 5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.moveTo(0, 1); g.lineTo(0, -7); g.lineTo(5, -1); g.closePath(); g.fill(); }
      else if (kind === "pier") { g.moveTo(-8, -3); g.lineTo(8, -3); g.moveTo(-5, -3); g.lineTo(-5, 3); g.moveTo(0, -3); g.lineTo(0, 3); g.moveTo(5, -3); g.lineTo(5, 3); g.stroke(); g.beginPath(); g.moveTo(-8, 6.5); g.quadraticCurveTo(-4, 4, 0, 6.5); g.quadraticCurveTo(4, 9, 8, 6.5); g.stroke(); }
      else { g.moveTo(-7, -1); g.quadraticCurveTo(0, -11, 7, -1); g.closePath(); g.fill(); g.beginPath(); g.moveTo(0, -1); g.lineTo(0, 6); g.moveTo(-8, 6.5); g.lineTo(8, 6.5); g.stroke(); }
      g.restore();
      return { width: s, height: s, data: g.getImageData(0, 0, s, s).data };
    }
    var done = {};
    function tryKinds() {
      ["launch", "pier", "beach"].forEach(function (k) {
        var id = "pl-" + k;
        if (done[k] || !m.getLayer(id + "-cl") || !m.hasImage(id + "-icon")) return;
        try {
          m.updateImage(id + "-icon", icon(k));
          m.setPaintProperty(id + "-cl", "circle-color", "rgba(17,23,30,.88)");
          m.setPaintProperty(id + "-cl", "circle-stroke-color", "rgba(255,255,255,.85)");
          m.setPaintProperty(id + "-cl", "circle-stroke-width", 1.5);
          m.setPaintProperty(id + "-cl", "circle-radius", ["step", ["get", "point_count"], 13, 10, 16, 40, 19]);
          m.setPaintProperty(id + "-cn", "text-color", "#fff");
          m.setLayoutProperty(id + "-cn", "text-size", 12);
          done[k] = 1;
        } catch (e) { /* try again on the next styledata */ }
      });
      return done.launch && done.pier && done.beach;
    }
    if (!tryKinds()) {
      var f = function () { if (tryKinds()) m.off("styledata", f); };
      m.on("styledata", f);
    }
  }
  function declutter(m) {
    // Compass only when the map is turned or tilted.
    var cont = m.getContainer();
    var north = function () { cont.classList.toggle("st-north", Math.abs(m.getBearing()) < 0.5 && m.getPitch() < 0.5); };
    m.on("rotate", north); m.on("pitch", north); north();
    // Attribution folded behind its (i) at every width (it stays one tap away).
    var fold = function () {
      document.querySelectorAll(".maplibregl-ctrl-attrib.maplibregl-compact").forEach(function (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); });
    };
    fold(); setTimeout(fold, 600);
    // Wind starts off (Layers): app.js adds its markers whatever the box says.
    var wind = document.querySelector('input[data-layer="wind"]');
    var sync = function () { document.body.classList.toggle("st-nowind", !!(wind && !wind.checked)); };
    if (wind) wind.addEventListener("change", sync);
    sync();
    // Nothing stays open over the map after the user goes back to it.
    m.on("movestart", function (e) { if (e && e.originalEvent) closePanels(); });
    m.on("click", function () { closePanels(); });
    restyleMarkers(m);
  }

  // ---------- start ----------
  function onReady() {
    var m = map();
    if (!m) return;
    declutter(m);
    wireLongPress(m);
    wps.forEach(addPin);
    watchCard();
    m.on("moveend", emptySoon);
    m.on("idle", emptySoon);
    document.addEventListener("change", function (e) { if (e.target && e.target.closest && e.target.closest("#layers")) emptySoon(); });
    window.addEventListener("salish:species", emptySoon);
    window.addEventListener("salish:predictions", emptySoon);
    if (!lsGet(WELCOME_KEY)) showWelcomePill();
  }
  function wire() { wireBrand(); wirePanel(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
  if (window.SalishReady) onReady(); else window.addEventListener("salish:ready", onReady);

  window.SalishSearch = { open: function (q) { openSearch(q); }, close: function () { closeSearch(); }, register: register, providers: function () { return providers.map(function (p) { return p.name; }); } };
  window.SalishWelcome = { open: openWelcome, close: closeWelcome };
  window.SalishWaypoints = { list: function () { return wps.slice(); }, show: showWaypoint };
})();
