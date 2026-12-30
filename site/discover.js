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
  var WELCOME_KEY = "st-welcome-v1", WP_KEY = "st-waypoints", RECENT_KEY = "st-recent-search";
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

  // ---------- icons (DESIGN.md §25 Blackboard: chalk #F1F5F9 + cyan #22D3EE) ----------
  var ICON = {
    current: '<path d="M3 15c3-3 6-3 9 0s6 3 9 0" fill="none" stroke="#22D3EE" stroke-width="2" stroke-linecap="round"/><path d="M6 9h10m-3-3 3 3-3 3" fill="none" stroke="#F1F5F9" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    area: '<polygon points="4,7 13,4 20,9 18,19 7,18" fill="rgba(34,211,238,.12)" stroke="#22D3EE" stroke-width="1.8" stroke-linejoin="round"/>',
    launch: '<path d="M3 19 21 9v10Z" fill="none" stroke="#F1F5F9" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 12h7l-1.5 2.5h-4Z" fill="#22D3EE"/>',
    pier: '<path d="M3 9h18M6 9v6M12 9v6M18 9v6" stroke="#F1F5F9" stroke-width="1.8" stroke-linecap="round"/><path d="M3 18c3-2 6 2 9 0s6 2 9 0" fill="none" stroke="#22D3EE" stroke-width="1.8" stroke-linecap="round"/>',
    beach: '<path d="M5 11a7 7 0 0 1 14 0Z" fill="none" stroke="#F1F5F9" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 11v8" stroke="#F1F5F9" stroke-width="1.8"/><path d="M3 20h18" stroke="#22D3EE" stroke-width="1.8" stroke-linecap="round"/>',
    river: '<path d="M7 3c4 4-4 6 0 10s-4 6 0 8M15 3c4 4-4 6 0 10s-4 6 0 8" fill="none" stroke="#22D3EE" stroke-width="1.8" stroke-linecap="round"/>',
    lake: '<ellipse cx="12" cy="13" rx="9" ry="5.5" fill="none" stroke="#22D3EE" stroke-width="1.8"/><path d="M8 13c2-1.5 6-1.5 8 0" fill="none" stroke="#F1F5F9" stroke-width="1.6" stroke-linecap="round"/>',
    stock: '<path d="M3 12c3-4 8-5 12-2l3-3v10l-3-3c-4 3-9 2-12-2Z" fill="none" stroke="#F1F5F9" stroke-width="1.7" stroke-linejoin="round"/><circle cx="19.5" cy="5" r="2" fill="#22D3EE"/>',
    rig: '<path d="M12 2v10" stroke="#F1F5F9" stroke-width="1.8" stroke-linecap="round"/><path d="M12 12a4 4 0 1 1-4 4" fill="none" stroke="#22D3EE" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="4" r="1.6" fill="#F1F5F9"/>',
    knot: '<path d="M3 12h4c3 0 3-5 6-5s3 10 0 10-3-5-6-5" fill="none" stroke="#F1F5F9" stroke-width="1.8" stroke-linecap="round"/><path d="M13 12h8" stroke="#22D3EE" stroke-width="1.8" stroke-linecap="round"/>',
    fish: '<path d="M2 12c3-5 9-6 13-2l3-3v10l-3-3c-4 4-10 3-13-2Z" fill="none" stroke="#F1F5F9" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7" cy="11" r="1.2" fill="#22D3EE"/>',
    run: '<rect x="3" y="5" width="18" height="15" rx="3" fill="none" stroke="#F1F5F9" stroke-width="1.7"/><path d="M3 10h18" stroke="#F1F5F9" stroke-width="1.7"/><path d="M7 14h6" stroke="#22D3EE" stroke-width="2.4" stroke-linecap="round"/>',
    hotspot: '<circle cx="12" cy="12" r="8" fill="none" stroke="#F1F5F9" stroke-width="1.7"/><circle cx="12" cy="12" r="3" fill="#22D3EE"/>',
    waypoint: '<path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11Z" fill="none" stroke="#F1F5F9" stroke-width="1.8"/><circle cx="12" cy="10" r="2.2" fill="#22D3EE"/>',
    dot: '<circle cx="12" cy="12" r="4" fill="#F1F5F9"/>'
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
  function syncStockingList(feed) {
    var S = window.SalishStocking;
    if (!S || (S.isAvailable && !S.isAvailable()) || !feed || typeof feed !== "object" || Array.isArray(feed) ||
        feed.__fromCache === true || feed.status !== "ok" || feed.error || feed.stale === true || !Array.isArray(feed.waters)) {
      lists.stocking = [];
      render();
      return;
    }
    // recent() drops kind and sorts by recency. Join by feed ID, never by name or row order.
    var kinds = new Map();
    feed.waters.forEach(function (w) {
      if (w && typeof w === "object" && typeof w.id === "string" && w.id) kinds.set(w.id, w.kind);
    });
    lists.stocking = (S.recent ? S.recent(120) : []).filter(function (w) {
      return w && typeof w === "object" && typeof w.id === "string" && w.id && typeof w.name === "string" && w.name && Number.isFinite(w.ago);
    }).map(function (w) {
      return Object.assign({}, w, { kind: kinds.get(w.id) || w.kind });
    });
    render();
  }
  window.addEventListener("salish:stocking-ready", function (e) {
    syncStockingList(e && e.detail && e.detail.data);
  });
  window.addEventListener("salish:stocking-state", function (e) {
    var det = e && e.detail;
    syncStockingList(det && det.available ? det.data : null);
  });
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
    if (!lists.stocking || !lists.stocking.length) {
      if (!lists.stocking) lists.stocking = [];
      var S = window.SalishStocking;
      if (S && S.ready) Promise.resolve(S.ready).then(syncStockingList).catch(function () {});
    }
  }

  var KIND = { launch: ["Boat launch", "launch"], pier: ["Fishing pier", "pier"], beach: ["Beach", "beach"] };
  // WDFW's own Marine Area names, letter for letter: the name on the WDFW page that data/marine_areas.csv cites (the same
  // spelling the What's hot cards and the rules show). scripts/check_mirrors.py fails the build if this table drifts from it.
  var AREA = { "5": "Sekiu and Pillar Point", "6": "East Juan de Fuca Strait", "7": "San Juan Islands", "8-1": "Deception Pass, Hope Island, and Skagit Bay", "8-2": "Ports Susan and Gardner", "9": "Admiralty Inlet", "10": "Seattle-Bremerton Area", "11": "Tacoma-Vashon Island", "12": "Hood Canal", "13": "South Puget Sound" };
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
    window.open(url, "_blank", "noopener,noreferrer");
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
  // Search already owns an exact feature. A synthetic map tap can hit a
  // different place in the same 40 px target or trigger two layer handlers.
  window.addEventListener("pagehide", cancelPendingPlace);
  window.addEventListener("popstate", cancelPendingPlace);
  window.addEventListener("salish:activity", cancelPendingPlace);
  window.addEventListener("salish:card", cancelPendingPlace);
  window.addEventListener("keydown", function (e) { if (e.key === "Escape") cancelPendingPlace(); }, true);
  // A new gesture can stop flyTo and synchronously emit moveend. Cancel
  // before the map handles it, including during the outgoing Search fade.
  window.addEventListener("pointerdown", cancelPendingPlace, true);
  document.addEventListener("focusin", function (e) {
    if (pendingPlace && e.target.closest && e.target.closest('dialog[open], [aria-modal="true"]:not(.ds)')) cancelPendingPlace();
  }, true);
  function openPlace(f) {
    cancelPendingPlace();
    var m = map(), c = f.geometry.coordinates, kind = f.properties.kind;
    if (!m) return;
    setBox('input[data-place="' + kind + '"]', true);
    // Stop a previous flight before listening for this one. Its moveend can
    // fire synchronously from flyTo, as can ours with reduced motion enabled.
    if (m.isMoving && m.isMoving() && m.stop) m.stop();
    var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    var timer, retries = 0;
    function cancel() {
      if (pendingPlace !== cancel) return;
      pendingPlace = null;
      clearTimeout(timer);
      if (m.off) m.off("moveend", show);
    }
    function show() {
      if (pendingPlace !== cancel) return;
      clearTimeout(timer);
      if (dialogOpen()) return cancel();
      if (window.SalishPlaces && window.SalishPlaces.openFeature) {
        cancel();
        window.SalishPlaces.openFeature(f);
      } else if (retries++ < 20) {
        timer = setTimeout(show, 100);
      } else {
        cancel();
        var notice = document.getElementById("searchWait");
        if (notice && notice.showPopover) {
          notice.textContent = "Place details unavailable. Reload to retry.";
          notice.showPopover();
        }
      }
    }
    pendingPlace = cancel;
    m.once("moveend", show);
    timer = setTimeout(show, reduced ? 300 : 1200);
    m.flyTo({ center: c, zoom: 14, offset: [0, phone() ? -140 : 0], duration: 900 });
  }
  var pendingPlace = null;
  function dialogOpen() {
    if (typeof document === "undefined" || !document.querySelectorAll) return false;
    return Array.from(document.querySelectorAll('dialog[open], [aria-modal="true"]')).some(function (d) {
      if (d.hidden || (d.classList && d.classList.contains("ds"))) return false; // Search itself fades out after selection.
      if (d.checkVisibility) return d.checkVisibility({ visibilityProperty: true });
      var cs = window.getComputedStyle ? window.getComputedStyle(d) : null;
      return !cs || (cs.display !== "none" && cs.visibility !== "hidden");
    });
  }
  function cancelPendingPlace() { if (pendingPlace) pendingPlace(); }

  function placeWhy(p) {
    if (p.squid) return "WDFW squid pier";
    var perks = [/^yes$/i.test(p.parking || "") && "Parking", /^yes$/i.test(p.restrooms || "") && "Restrooms"].filter(Boolean);
    return perks.length ? perks.join(" · ") : (p.owner && norm(p.owner) !== norm(p.name) ? p.owner : "");
  }
  function capWord(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""; }
  function shortWhere(w) {
    var clean = (Array.isArray(w) ? w : (w ? [w] : [])).map(function (x) { return String(x).replace(/^Marine Area\s+/i, "MA "); });
    return clean.length > 3 ? clean.slice(0, 3).join(", ") + " +" + (clean.length - 3) : clean.join(", ");
  }
  function firstLine(s, max) {
    var line = s ? (String(s).split(/(?<=[.!?])\s+/)[0] || String(s)) : "";
    return line.length > max ? line.slice(0, max - 1).trim() + "…" : line;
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
        return { title: L.title + " ↗", sub: "Official WDFW · " + (L.sub ? L.sub.replace(/^WDFW\s+/i, "") : "Check current rules"), icon: "fish", action: function () { openOfficial(L.url); } };
      });
  } });
  // A station's speed, predicted slack and planning interval are separate facts.
  function currentSummary(st, station) {
    if (!st || st.phase === "none" || !station || station.status !== "ok") return "Current unavailable";
    var speed = st.speed, line = "Current unavailable";
    if (Number.isFinite(speed)) {
      var kt = Math.abs(speed).toFixed(1);
      if (kt === "0.0") line = "Predicted current near zero · 0.0 kt";
      else if (!st.unknown && st.phase === "slack") line = "Estimated weak current · " + kt + " kt predicted";
      else if (!st.unknown && (st.phase === "flood" || st.phase === "ebb")) line = (speed > 0 ? "Flooding" : "Ebbing") + " · " + kt + " kt predicted";
    }
    var now = NOW(), e = currentTurn(station, now, st);
    if (e) {
      line += " · Predicted slack " + pt(e.time_utc);
      var w = fishingWindow(e);
      if (w) line += " · Slack fishing window " + pt(w[0]) + "–" + pt(w[1]);
    }
    return line;
  }
  function fishingWindow(e) {
    var S = window.SalishSlack;
    return S && typeof S.fishingWindow === "function" ? S.fishingWindow(e) : null;
  }
  function currentTurn(station, now, state) {
    var active = null, next = null;
    var events = Array.isArray(station.events) ? station.events : [];
    events.concat(state ? [state.activeSlack, state.nextSlack] : []).forEach(function (e) {
      if (!e || e.type !== "slack" || typeof e.time_utc !== "string") return;
      var t = Date.parse(e.time_utc);
      if (!Number.isFinite(t)) return;
      var w = fishingWindow(e);
      if (w && now >= w[0] && now <= w[1] && (!active || Math.abs(t - now) < Math.abs(Date.parse(active.time_utc) - now))) active = e;
      if (t >= now && (!next || t < Date.parse(next.time_utc))) next = e;
    });
    return active || next;
  }
  register({ name: "Current stations", rank: 10, search: function (q) {
    var P = window.SalishPredictions, cur = (P && P.currents) || {};
    var list = Object.keys(cur).filter(function (id) {
      var st = cur[id];
      return st && st.status === "ok" && st.private !== true && st.public !== false && Number.isFinite(st.lat) && Number.isFinite(st.lon);
    }).map(function (id) { var s = cur[id]; s.__id = id; return s; });
    return top(list, q, function (s) { return s.spot; }, function (s) { return s.__id + " " + s.station_name + " current slack tide"; }, 8, function (s) { return [s.__id]; }).map(function (s) {
      var st = window.SalishCurrentState && window.SalishCurrentState(s.__id);
      var sub = "Current station · " + currentSummary(st, s);
      return { title: s.spot, sub: sub, icon: "current", action: function () { window.SalishOpenCurrent && window.SalishOpenCurrent(s.__id); } };
    });
  } });
  register({ name: "Lake trips", rank: 18, search: function (q) {
    var start = window.SalishStart;
    if (!start || !start.open || !start.search) return [];
    return start.search(q).filter(function (r) { return r[2] === "lake-trip"; }).map(function (r) {
      return { title:r[1], sub:r[3], icon:"lake", action:function () { start.open(r); } };
    });
  } });
  register({ name: "Washington towns", rank: 19, search: function (q) {
    var start = window.SalishStart;
    if (!start || !start.openTown) return [];
    return start.search(q).filter(function (r) { return r[2] === "town"; }).map(function (r) {
      return { title:r[1], sub:"Washington · Town center", icon:"dot", action:function () { start.openTown(r[1]); } };
    });
  } });
  register({ name: "Places", rank: 20, search: function (q) {
    return top(lists.places || [], q, function (f) { return f.properties.name; }, placeMore, 30, function (f) { return f.properties.aliases || []; }).map(function (f) {
      var p = f.properties, k = KIND[p.kind] || ["Place", "dot"];
      var parts = [k[0]];
      if (p.marine_area) parts.push("MA " + p.marine_area + (AREA[p.marine_area] ? " (" + AREA[p.marine_area] + ")" : ""));
      var why = placeWhy(p);
      if (why) parts.push(why);
      return { title: p.name, sub: parts.join(" · "), icon: k[1], action: function () { openPlace(f); } };
    });
  } });
  register({ name: "Rivers & lakes", rank: 30, search: function (q) {
    var W = window.SalishWaters, list = W && W.waters ? W.waters() : [];
    if (!list.length && window.SalishStart) {
      return window.SalishStart.search(q).filter(function (r) { return r[2] === "water"; }).map(function (r) {
        return { title:r[1], sub:r[4] === "lake" ? "Lake" : "River", icon:r[4],
          action:function () { window.SalishStart.open(r); } };
      });
    }
    return top(list, q, function (w) { return w.name; }, function (w) { return w.type + " " + (w.region || "") + " " + (w.species || []).join(" "); }, 20).map(function (w) {
      var sp = (w.species || []).slice(0, 3).map(capWord).join(", ");
      var parts = [w.type === "lake" ? "Lake" : "River"];
      if (w.region) parts.push(w.region);
      if (sp) parts.push(sp);
      return { title: w.name, sub: parts.join(" · "), icon: w.type === "lake" ? "lake" : "river",
        action: function () {
          if (W.openCard && Number.isFinite(w.lat) && Number.isFinite(w.lon)) W.openCard(w.id);
          else W.openWater(w.id);
        } };
    });
  } });
  register({ name: "Stocked waters", rank: 35, search: function (q) {
    var S = window.SalishStocking;
    if (S && S.isAvailable && !S.isAvailable()) return [];
    return top(lists.stocking || [], q, function (w) { return w.name; }, function (w) {
      return "stocked " + (w.species || []).join(" ") + (w.catchable ? " catchable" : "") + (w.fry ? " fry fingerling" : "");
    }, 20).map(function (w) {
      var when = w.ago === 0 ? "Planted today" : "Planted " + w.ago + (w.ago === 1 ? " day ago" : " days ago");
      var parts = [w.kind === "lake" ? "Stocked lake" : w.kind === "river" ? "Stocked river" : "Stocked water"];
      if (w.county) parts.push(w.county + " County");
      var stockTag = w.catchable && w.fry ? "Catchable & fry" : w.catchable ? "Catchable" : w.fry ? "Fry/fingerling" : "";
      if (stockTag) parts.push(stockTag);
      parts.push(when);
      return { title: w.name, sub: parts.join(" · "), icon: "stock",
        action: function () { S.openWater(w.id); } };
    });
  } });
  register({ name: "Fish", rank: 40, search: function (q) {
    var S = window.SalishSpecies;
    return top(lists.species || [], q, function (s) { return s.name; }, function (s) { return s.id + " " + s.also; }, 8).map(function (s) {
      return { title: s.name, sub: "Fish guide" + (s.one ? " · " + firstLine(s.one, 72) : ""), icon: "fish", action: function () { if (S) { call(function () { S.focus(s.id); }); S.open(); } } };
    });
  } });
  register({ name: "Run calendar", rank: 45, search: function (q) {
    var R = window.SalishRuns, list = R && R.runs ? R.runs() : [];
    return top(list, q, function (r) { return r.name; }, function (r) { return r.species + " " + (Array.isArray(r.where) ? r.where.join(" ") : (r.where || "")) + " run"; }, 8).map(function (r) {
      var parts = ["Salmon run"];
      var areaTxt = shortWhere(r.where);
      if (areaTxt) parts.push(areaTxt);
      var why = firstLine(r.text, 64);
      if (why) parts.push(why);
      return { title: r.name, sub: parts.join(" · "), icon: "run", action: function () { R.openRun(r.id); } };
    });
  } });
  register({ name: "Rigs & knots", rank: 50, search: function (q) {
    var R = window.SalishRigs;
    return top(lists.rigs || [], q, function (it) { return it.name; }, function (it) { return it.kind + " " + (it["for"] || []).join(" ") + " " + (it.water || []).join(" ") + " " + (it.one_line || ""); }, 20).map(function (it) {
      return { title: it.name, sub: (it.kind === "knot" ? "Knot" : "Rig") + (it.one_line ? " · " + firstLine(it.one_line, 72) : ""), icon: it.kind === "knot" ? "knot" : "rig",
        action: function () { R.open({ id: it.id }); } };
    });
  } });
  register({ name: "Marine areas", rank: 11, search: function (q) {
    var T = window.SalishTap, st = T && T._store;
    if (!st || !st.maFeatures) return [];
    var list = Object.keys(st.maFeatures).map(function (area) {
      var p = st.maFeatures[area].properties || {};
      var cleanName = String(p.name || "").replace(/\s+Area$/i, "").trim();
      return { area: area, name: cleanName, label: "Marine Area " + area + (cleanName ? " · " + cleanName : "") };
    });
    return top(list, q, function (x) { return x.label; }, function (x) { return "ma " + x.area + " marine area " + x.name; }, 8).map(function (x) {
      return { title: x.label, sub: "WDFW Marine Area · Fly to boundary on map", icon: "area",
        action: function () { T.goPlace("Marine Area " + x.area); } };
    });
  } });
  register({ name: "My waypoints", rank: 5, search: function (q) {
    return top(wps, q, function (w) { return w.name; }, function () { return "waypoint saved mine"; }, 10).map(function (w) {
      return { title: w.name, sub: "Saved waypoint · " + ddm(w.lat, w.lon), icon: "waypoint", action: function () { showWaypoint(w.lat, w.lon, w); } };
    });
  } });
  (window.SalishSearchPending || []).forEach(register);

  // ---------- search sheet ----------
  var BASE_EX = ["Marine Area 10", "Point No Point", "Edmonds Pier", "Lake Stevens", "Skagit River", "crab", "squid", "slip bobber"];
  var examples = BASE_EX.slice(), ui = null, rot = null, rotI = 0, expanded = {};
  function loadRecent() {
    try { var a = JSON.parse(lsGet(RECENT_KEY) || "[]"); return Array.isArray(a) ? a.filter(Boolean).slice(0, 4) : []; }
    catch (e) { return []; }
  }
  function saveRecent(label) {
    var s = String(label || "").replace(/\s*↗$/, "").trim();
    if (!s || s.length > 48) return;
    var next = [s].concat(loadRecent().filter(function (x) { return x.toLowerCase() !== s.toLowerCase(); })).slice(0, 4);
    lsSet(RECENT_KEY, JSON.stringify(next));
  }
  function buildExamples() {
    var ex = [];
    providers.forEach(function (p) {
      if (Array.isArray(p.examples)) ex = ex.concat(p.examples.slice(0, 2));
      else if (/hot ?spot/i.test(p.name)) ex = ex.concat(["Shipwreck", "Possession East Bar"]);
    });
    return ex.concat(BASE_EX).filter(function (x, i, a) { return a.indexOf(x) === i; });
  }
  function syncClear() {
    if (ui && ui.clear) ui.clear.hidden = !ui.input.value;
  }
  function openSearch(q) {
    cancelPendingPlace();
    if (window.SalishFetch) window.SalishFetch.needDetails();
    if (ui) { if (q != null) { ui.input.value = q; syncClear(); render(); } ui.input.focus(); return; }
    loadLists();
    examples = buildExamples();
    var el = document.createElement("div");
    el.className = "ds";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Search");
    el.innerHTML = '<div class="ds-in"><div class="ds-top"><button type="button" class="ds-back" aria-label="Close search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>' +
      '<label class="ds-field">' + MAG + '<span class="vh">Search places, waters, rigs and fish</span><input type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false">' +
      '<button type="button" class="ds-clear" aria-label="Clear search" hidden>×</button></label></div>' +
      '<div class="ds-body" aria-live="polite"></div></div>';
    document.body.appendChild(el);
    ui = { el: el, input: el.querySelector("input"), clear: el.querySelector(".ds-clear"), body: el.querySelector(".ds-body"), last: document.activeElement, kb: -1 };
    expanded = {};
    if (q) ui.input.value = q;
    syncClear();
    el.querySelector(".ds-back").addEventListener("click", function () { closeSearch(); });
    ui.clear.addEventListener("click", function () { if (!ui) return; ui.input.value = ""; ui.kb = -1; expanded = {}; syncClear(); render(); ui.input.focus(); });
    ui.input.addEventListener("input", function () { if (!ui) return; ui.kb = -1; expanded = {}; syncClear(); render(); });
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
    el.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || e.isComposing || !ui || ui.el !== el) return;
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    });
    el.addEventListener("click", function (e) {
      var c = e.target.closest("[data-q]");
      if (c) { ui.input.value = c.getAttribute("data-q"); expanded = {}; syncClear(); render(); ui.input.focus(); return; }
      var go = e.target.closest("[data-go]");
      if (go) { var fn = GO[go.getAttribute("data-go")]; closeSearch(true); if (fn) call(fn); return; }
      var more = e.target.closest("[data-more]");
      if (more) { expanded[more.getAttribute("data-more")] = 1; render(); }
    });
    render();
    rotate();
    requestAnimationFrame(function () {
      if (!ui || ui.el !== el) return;
      el.classList.add("show");
      ui.input.focus();
    });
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
    // Stop trapping clicks and keyboard focus while the old panel fades out.
    u.el.inert = true;
    u.el.classList.remove("show");
    setTimeout(function () { u.el.remove(); }, 220);
    brandState(false);
    var ret = (u.last && u.last !== document.body && u.last.isConnected) ? u.last : brand;
    if (!quiet && ret && ret.focus) ret.focus({ preventScroll: true });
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
      h += '<p class="ds-lede">Tap a chip or type any place, station, area, water or rig.</p>';
      var rec = loadRecent();
      if (rec.length) h += '<h3 class="ds-h">Recent</h3>' + chips(rec);
      h += '<h3 class="ds-h">Try</h3>' + chips(examples.slice(0, 8));
      var go = [
        ["runs", "Run calendar", "Salt-water salmon runs by month", "run", window.SalishRuns],
        ["waters", "Rivers & Lakes", "Freshwater run calendars & river flow", "river", window.SalishWaters],
        ["stocked", "Stocked this week", "Recent WDFW fish plants", "stock", window.SalishStocking],
        ["reports", "Latest catch reports", "WDFW creel checks at ramps & piers", "fish", window.SalishReports],
        ["rigs", "Rigs & knots", "Blackboard gear & knot drawings", "rig", window.SalishRigs],
        ["welcome", "Why anglers switch", "6 things SalishTides does differently", "hotspot", true]
      ].filter(function (g) { return g[4]; });
      h += '<h3 class="ds-h">Browse</h3><ul class="ds-list">' + go.map(function (g) {
        return '<li><button type="button" class="ds-item" data-go="' + g[0] + '"><span class="ds-ic">' + iconSVG(g[3]) + '</span><span class="ds-tx"><b>' + esc(g[1]) + "</b><small>" + esc(g[2]) + '</small></span><span class="ds-chev" aria-hidden="true">▸</span></button></li>';
      }).join("") + "</ul>";
      h += '<p class="ds-fine">Tip: long-press the water (right-click on desktop) to save a private waypoint.</p>';
      ui.body.innerHTML = h;
      ui.acts = [];
      return;
    }
    var acts = [], titles = [], any = false;
    providers.forEach(function (p, pi) {
      var res = [];
      try { res = p.search(q) || []; } catch (e) { res = []; }
      res = res.filter(function (r) { return r && r.title && typeof r.action === "function"; });
      if (!res.length) return;
      any = true;
      var key = String(pi), show = expanded[key] ? res : res.slice(0, 5);
      h += '<h3 class="ds-h">' + esc(p.name) + '</h3><ul class="ds-list">' + show.map(function (r) {
        acts.push(r.action);
        titles.push(r.title);
        return '<li><button type="button" class="ds-item" data-a="' + (acts.length - 1) + '"><span class="ds-ic">' + iconSVG(r.icon) + '</span><span class="ds-tx"><b>' + hilite(r.title, q) + "</b>" +
          (r.sub ? "<small>" + esc(r.sub) + "</small>" : "") + '</span><span class="ds-chev" aria-hidden="true">▸</span></button></li>';
      }).join("") + (res.length > show.length ? '<li><button type="button" class="ds-more" data-more="' + key + '">Show all ' + res.length + "</button></li>" : "") + "</ul>";
    });
    if (!any) h = '<p class="ds-none">No match for “' + esc(q) + '”.</p><h3 class="ds-h">Try</h3>' + chips(examples.slice(0, 8));
    ui.body.innerHTML = h;
    ui.acts = acts;
    ui.body.querySelectorAll("[data-a]").forEach(function (b) {
      b.addEventListener("click", function () {
        var idx = +b.getAttribute("data-a"), fn = acts[idx];
        saveRecent(titles[idx]);
        closeSearch(true);
        call(fn);
      });
    });
  }

  // Search button in the top bar.
  var brand = null;
  function brandState(open) { if (brand) brand.setAttribute("aria-expanded", String(!!open)); }
  function wireBrand() {
    brand = document.querySelector("#searchBtn");
    if (!brand || brand.classList.contains("ds-open")) return;
    brand.classList.add("ds-open");
    brand.setAttribute("role", "button");
    brand.setAttribute("tabindex", "0");
    brand.setAttribute("aria-label", "Search places, waters, rigs and fish");
    brand.setAttribute("aria-haspopup", "dialog");
    brand.setAttribute("aria-expanded", "false");
    brand.setAttribute("title", "Search places, waters, rigs & fish (press /)");
    brand.addEventListener("click", function () { openSearch(); });
    brand.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSearch(); } });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "/" || ui || e.metaKey || e.ctrlKey || e.altKey) return;
      var t = e.target, tag = t && t.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
      if (dialogOpen()) return;
      e.preventDefault(); openSearch();
    });
  }

  // ---------- "Why anglers switch" drawer (Blackboard §25.7 V3 drawings, zero invented numbers) ----------
  var dw = null;
  function bbFrame(w, h) {
    return '<rect x="0.5" y="0.5" width="' + (w - 1) + '" height="' + (h - 1) + '" rx="8" class="bb-bg"/>';
  }
  function bbEmpty(title, reason) {
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' + bbFrame(300, 132) +
      '<line x1="24" x2="276" y1="66" y2="66" class="chalk-leader"/>' +
      '<text x="150" y="56" text-anchor="middle" class="chalk-label">' + esc(title || "NO DATA") + "</text>" +
      '<text x="150" y="84" text-anchor="middle" class="chalk-unit">' + esc(reason || "No data loaded") + "</text></svg>";
  }
  function previewCurrent() {
    var P = window.SalishPredictions, st = P && P.currents && P.currents.PUG1509, now = NOW();
    var W = 300, H = 132, mid = 68, pts = [];
    if (st && st.status === "ok" && Array.isArray(st.series_kt) && st.series_kt.length > 3) {
      st.series_kt.forEach(function (p) {
        if (!Array.isArray(p) || !Number.isFinite(p[1])) return;
        var t = Date.parse(p[0]);
        if (t >= now - 3 * HOUR && t <= now + 12 * HOUR) pts.push([t, p[1]]);
      });
    }
    if (pts.length <= 3) return bbEmpty("NO DATA", "NOAA current unavailable");
    var max = Math.max(0.5, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
    var x = function (t) { return 18 + (t - (now - 3 * HOUR)) / (15 * HOUR) * (W - 36); }, y = function (v) { return mid - v / max * 36; };
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
    var start = now - 3 * HOUR, end = now + 12 * HOUR;
    var S = window.SalishSlack, day = S && typeof S.daylight === "function" ? S.daylight(st, start, end) : null;
    var bg = day && typeof S.backdrop === "function" ? S.backdrop(day, start, end, 18, W - 18, 26, 110) : "";
    var turn = currentTurn(st, now), t = turn && Date.parse(turn.time_utc);
    var slX = turn && t >= pts[0][0] && t <= pts[pts.length - 1][0] ? x(t) : null;
    var w = turn && fishingWindow(turn), band = "";
    if (w && slX != null) {
      var left = x(Math.max(w[0], start)), right = x(Math.min(w[1], end));
      band = '<rect x="' + left.toFixed(1) + '" y="26" width="' + (right - left).toFixed(1) + '" height="84" rx="2" class="chalk-cyan" stroke-dasharray="4 3"/>';
    }
    var nv = null, nowXY = null;
    for (var i = 1; i < pts.length; i++) {
      if (pts[i - 1][0] <= now && pts[i][0] >= now && pts[i][0] > pts[i - 1][0]) nv = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (now - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
    }
    if (nv != null) nowXY = [x(now), y(nv)];
    var slLabX = slX != null ? Math.max(124, Math.min(252, slX)) : null;
    var area = path + "L" + x(pts[pts.length - 1][0]).toFixed(1) + " " + mid + "L" + x(pts[0][0]).toFixed(1) + " " + mid + "Z";
    var description = "Jefferson Head predicted current" + (day && day.label ? " · " + day.label : "");
    return '<svg class="st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(description) + '">' +
      '<defs><pattern id="st-dw-c" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="7" class="pencil-hatch-cyan"/></pattern></defs>' +
      bbFrame(W, H) + bg +
      '<path d="' + area + '" class="pencil-water"/><path d="' + area + '" fill="url(#st-dw-c)" opacity="0.55"/>' +
      band +
      '<line x1="18" x2="' + (W - 18) + '" y1="' + mid + '" y2="' + mid + '" class="chalk-leader"/>' +
      '<path d="' + path + '" class="chalk-cyan-line"/>' +
      (slX != null ? '<circle cx="' + slX.toFixed(1) + '" cy="' + mid + '" r="3.5" class="bb-bg" stroke="#22D3EE" stroke-width="1.5"/>' +
        '<line x1="' + slX.toFixed(1) + '" y1="' + (mid - 4) + '" x2="' + slLabX.toFixed(1) + '" y2="23" class="chalk-leader"/>' +
        '<text x="' + slLabX.toFixed(1) + '" y="19" text-anchor="middle" class="chalk-cyan-tx">SLACK</text>' : "") +
      (nowXY ? '<line x1="' + nowXY[0].toFixed(1) + '" x2="' + nowXY[0].toFixed(1) + '" y1="26" y2="112" class="chalk-leader"/><circle cx="' + nowXY[0].toFixed(1) + '" cy="' + nowXY[1].toFixed(1) + '" r="4.5" class="pencil-gold-dot"/>' : "") +
      '<text x="18" y="20" class="chalk-unit">FLOOD</text>' +
      '<text x="18" y="120" class="chalk-unit">EBB</text></svg>';
  }
  function previewDepth() {
    // Qualitative depth-band shelf schematic in §25.10 colored pencil (cyan water band + pencil grey-green salmon; zero invented numbers)
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' +
      '<defs><pattern id="st-dw-d" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="7" class="pencil-hatch-cyan"/></pattern></defs>' +
      bbFrame(300, 132) +
      '<line x1="16" x2="210" y1="24" y2="24" class="chalk-cyan-line" stroke-dasharray="6 4"/>' +
      '<line x1="16" x2="210" y1="48" y2="48" class="chalk-leader"/>' +
      '<line x1="16" x2="210" y1="74" y2="74" class="chalk-leader"/>' +
      '<line x1="16" x2="210" y1="104" y2="104" class="chalk-leader"/>' +
      '<rect x="16" y="48" width="194" height="26" class="chalk-cyan" stroke-dasharray="4 3"/>' +
      '<rect x="17" y="49" width="192" height="24" fill="url(#st-dw-d)" opacity="0.6"/>' +
      '<path d="M16 28 C48 30 68 50 96 66 S144 110 174 104 S198 76 210 70" class="chalk-ink"/>' +
      '<g transform="translate(148,61)">' +
      '<path d="M-13 0 Q-4 -6 6 -2 L13 -5.5 L10 0 L13 5.5 L6 2 Q-4 6 -13 0 Z" class="pencil-fish"/>' +
      '<circle cx="-7.5" cy="-1" r="1" fill="#F1F5F9"/></g>' +
      '<circle cx="96" cy="66" r="4" class="pencil-gold-dot"/>' +
      '<line x1="100" y1="62" x2="112" y2="42" class="chalk-leader"/>' +
      '<text x="116" y="42" class="chalk-label">BAND</text>' +
      '<text x="288" y="28" text-anchor="end" class="chalk-unit">SHALLOW</text>' +
      '<text x="288" y="65" text-anchor="end" class="chalk-cyan-tx">TARGET</text>' +
      '<text x="288" y="108" text-anchor="end" class="chalk-unit">DEEP</text></svg>';
  }
  function previewLanes() {
    // Real SalishRuns month spans only (data/runs.json months: [{m: 1..12, s: 1..3}]); fail closed when unavailable
    var realRuns = window.SalishRuns && window.SalishRuns.runs ? window.SalishRuns.runs() : [];
    var lanes = [];
    realRuns.forEach(function (r) {
      if (lanes.length >= 4) return;
      var ms = (r.months || []).map(function (x) { return Number(x && typeof x === "object" ? x.m : x) - 1; })
        .filter(function (x) { return isFinite(x) && x >= 0 && x <= 11; })
        .filter(function (x, i, a) { return a.indexOf(x) === i; })
        .sort(function (a, b) { return a - b; });
      if (!ms.length) return;
      // Split into contiguous month segments so winter runs (e.g. Nov-Apr) never falsely fill summer months
      var segs = [], st = ms[0], en = ms[0];
      for (var j = 1; j < ms.length; j++) {
        if (ms[j] === en + 1) en = ms[j];
        else { segs.push([st, en]); st = en = ms[j]; }
      }
      segs.push([st, en]);
      lanes.push(segs);
    });
    if (!lanes.length) return bbEmpty("NO DATA", "Run calendar unavailable");
    var mo = new Date(NOW()).getMonth(), tx = 24 + mo * 22.8, s = "";
    for (var m = 0; m < 12; m++) {
      s += '<text x="' + (24 + m * 22.8).toFixed(1) + '" y="22" text-anchor="middle" class="' + (m === mo ? "chalk-cyan-tx" : "chalk-unit") + '">' + "JFMAMJJASOND".charAt(m) + "</text>";
    }
    lanes.forEach(function (segs, i) {
      var yy = 34 + i * 22;
      s += '<line x1="16" x2="284" y1="' + (yy + 7) + '" y2="' + (yy + 7) + '" class="chalk-leader"/>';
      segs.forEach(function (seg) {
        var active = mo >= seg[0] && mo <= seg[1];
        s += '<rect x="' + (16 + seg[0] * 22.8).toFixed(1) + '" y="' + yy + '" width="' + ((seg[1] - seg[0] + 1) * 22.8).toFixed(1) + '" height="14" rx="4" class="' + (active ? "chalk-cyan" : "pencil-fish") + '" stroke-width="1.4"/>';
      });
    });
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' + bbFrame(300, 132) + s +
      '<line x1="' + tx.toFixed(1) + '" x2="' + tx.toFixed(1) + '" y1="28" y2="122" class="chalk-cyan-line" stroke-dasharray="4 3"/></svg>';
  }
  function previewRig() {
    // §25.10 colored-pencil Flasher & Hoochie rig schematic (fixed gear palette: silver flasher, gold swivel/beads/hook, coral #FB7185 hoochie; zero invented numbers)
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' +
      '<defs><pattern id="st-dw-s" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="6" class="pencil-hatch-slate"/></pattern></defs>' +
      bbFrame(300, 132) +
      // Mainline & leader
      '<line x1="18" y1="68" x2="46" y2="68" class="chalk-ink"/>' +
      '<line x1="138" y1="68" x2="188" y2="68" class="chalk-ink"/>' +
      // Holographic silver flasher blade with diagonal sheen facets
      '<polygon points="46,60 128,53 138,68 128,83 46,76" class="pencil-silver"/>' +
      '<polygon points="47,61 127,54 137,68 127,82 47,75" fill="url(#st-dw-s)" opacity="0.7"/>' +
      '<line x1="68" y1="58" x2="58" y2="77" class="chalk-cyan-line" opacity="0.65"/>' +
      '<line x1="94" y1="56" x2="84" y2="79" class="pencil-gold-line" opacity="0.65"/>' +
      // Gold swivels & beads (#FBBF24)
      '<circle cx="44" cy="68" r="3.5" class="pencil-gold"/>' +
      '<circle cx="141" cy="68" r="3.5" class="pencil-gold"/>' +
      '<circle cx="177" cy="68" r="3.5" class="pencil-gold-dot"/>' +
      '<circle cx="184" cy="68" r="3" class="pencil-gold-dot"/>' +
      // Coral pink hoochie squid body & skirt tentacles (#FB7185)
      '<path d="M189 68 Q195 57 214 58 L224 62 L224 74 L214 78 Q195 79 189 68 Z" class="pencil-coral"/>' +
      '<path d="M224 62 Q235 58 246 61 M224 66 Q236 65 248 67 M224 70 Q236 72 247 72 M224 74 Q234 78 245 77" fill="none" stroke="#FB7185" stroke-width="1.5" stroke-linecap="round"/>' +
      '<circle cx="201" cy="65" r="2" fill="#F1F5F9"/>' +
      // Gold trailing hook (#FBBF24)
      '<path d="M228 68 H258 C266 68 268 78 260 80 C255 81 252 77 254 73" class="pencil-gold-line"/>' +
      // Chalk 4-3 dashed leaders + small-caps labels
      '<line x1="88" y1="54" x2="88" y2="28" class="chalk-leader"/><text x="88" y="23" text-anchor="middle" class="chalk-label">FLASHER</text>' +
      '<line x1="177" y1="73" x2="160" y2="105" class="chalk-leader"/><text x="156" y="117" text-anchor="middle" class="pencil-gold-tx">BEAD</text>' +
      '<line x1="210" y1="57" x2="210" y2="28" class="chalk-leader"/><text x="210" y="23" text-anchor="middle" class="pencil-coral-tx">HOOCHIE</text>' +
      '<line x1="260" y1="82" x2="260" y2="105" class="chalk-leader"/><text x="260" y="117" text-anchor="middle" class="pencil-gold-tx">HOOK</text></svg>';
  }
  function previewPhone() {
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' + bbFrame(300, 132) +
      '<rect x="118" y="14" width="64" height="104" rx="10" class="pencil-water-ebb"/>' +
      '<rect x="118" y="14" width="64" height="104" rx="10" class="chalk-ink"/>' +
      '<path d="M126 74c8-6 16-6 24 0s16 6 24 0" class="chalk-cyan-line" stroke-dasharray="4 3"/>' +
      '<path d="M150 40 L159 49 L150 58 L141 49 Z" class="pencil-gold"/>' +
      '<line x1="90" y1="64" x2="116" y2="64" class="chalk-leader"/>' +
      '<text x="86" y="68" text-anchor="end" class="chalk-unit">NO LOGIN</text>' +
      '<path d="M194 64h40m-8-7 8 7-8 7" class="chalk-ink"/>' +
      '<text x="240" y="68" class="chalk-cyan-tx">GPX</text></svg>';
  }
  function previewReports() {
    // Real WDFW creel rows only (showing n anglers sampled and latest date); fail closed to "No data" plate when unavailable
    var rep = window.SalishReports && window.SalishReports.hot ? window.SalishReports.hot(60) : null;
    var areas = rep && Array.isArray(rep.areas) ? rep.areas.filter(function (a) { return a && a.anglers > 0; }).slice(0, 5) : [];
    if (!areas.length) return bbEmpty("NO DATA", "WDFW creel unavailable");
    var totN = 0, bars = areas.map(function (a) {
      totN += a.anglers;
      var fish = 0;
      for (var k in a.fish) fish += a.fish[k] || 0;
      return { area: a.area, rate: fish / a.anglers };
    });
    var maxR = Math.max.apply(null, bars.map(function (b) { return b.rate; })), topI = 0;
    bars.forEach(function (b, i) { if (b.rate > bars[topI].rate) topI = i; });
    var span = 236, step = span / bars.length, bw = Math.min(28, step * 0.56), s = "";
    bars.forEach(function (b, i) {
      var cx = 32 + step * (i + 0.5), h = maxR > 0 ? Math.max(4, Math.round(b.rate / maxR * 58)) : 4;
      s += '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + (100 - h) + '" width="' + bw.toFixed(1) + '" height="' + h + '" rx="4" class="' + (i === topI && maxR > 0 ? "chalk-cyan" : "pencil-fish") + '" stroke-width="1.4"/>' +
        '<text x="' + cx.toFixed(1) + '" y="118" text-anchor="middle" class="chalk-unit">A' + esc(b.area) + "</text>";
    });
    var meta = "CREEL · n=" + totN + (rep.latest_date ? " · " + rep.latest_date.slice(5) : "");
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' + bbFrame(300, 132) +
      '<text x="150" y="24" text-anchor="middle" class="chalk-cyan-tx">' + esc(meta) + "</text>" +
      '<line x1="24" x2="276" y1="100" y2="100" class="chalk-leader"/>' + s + "</svg>";
  }
  function countText(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function cards() {
    var P = window.SalishPredictions, station = P && P.currents && P.currents.PUG1509;
    var st = window.SalishCurrentState && window.SalishCurrentState("PUG1509");
    var live = "Jefferson Head · " + esc(currentSummary(st, station));
    var nRuns = window.SalishRuns && window.SalishRuns.runs ? window.SalishRuns.runs().length : 0;
    var nWaters = window.SalishWaters && window.SalishWaters.waters ? window.SalishWaters.waters().length : 0;
    var nRigs = (lists.rigs && lists.rigs.length) || 0;
    var H = window.SalishHotspots, out = [];
    out.push({ t: "Slack and current", p: "NOAA predicts when the horizontal current will be near zero. Plan for 30 minutes before and after that time. The estimated weak-current interval varies by station and actual flow can differ.", live: live, pv: previewCurrent(),
      go: function () { window.SalishOpenCurrent && window.SalishOpenCurrent("PUG1509"); } });
    out.push({ t: "Depth contours on NOAA survey data", p: "Simple 30 ft MLLW contour lines from NOAA BlueTopo surveys across Puget Sound, the Strait and the San Juans. Optional depth bands sit in Layers.", pv: previewDepth(),
      go: function () { setBox('input[data-layer="depth"]', true); var m = map(); if (m) m.flyTo({ center: [-122.45, 47.80], zoom: 11, duration: 1000 }); } });
    if (H) {
      out.push({ t: "Named holes and Recon Briefs", p: "Local holes under the names anglers use, each with a sourced Recon Brief. Search them by nickname or toggle Named holes in Layers.", pv: previewHot(),
        go: function () {
          setBox("#hsLayer", true);
          if (typeof H.setVisible === "function") H.setVisible(true);
          var openFirst = function () {
            var all = typeof H.list === "function" ? H.list() : [];
            var pick = all.filter(function (s) { return s && s.spot_id === "jefferson-head"; })[0] || all[0];
            if (pick && typeof H.open === "function") H.open(pick.spot_id);
          };
          if (typeof H.load === "function") Promise.resolve(H.load()).then(openFirst).catch(function () {});
          else openFirst();
        } });
    } else {
      out.push({ t: "Catch reports from WDFW", p: "WDFW creel checks from the last 60 days: fish per angler by ramp, marine area and species.", pv: previewReports(),
        go: function () { window.SalishReports && window.SalishReports.open(); } });
    }
    out.push({ t: "Saltwater, rivers, lakes and stocking", p: (nRuns ? countText(nRuns, "saltwater run", "saltwater runs") : "Saltwater runs") + " on the Run Calendar, " + (nWaters ? nWaters + " river and lake calendars" : "river and lake calendars") + ", and WDFW fish plants (120 days on map, last 14 days glow).", pv: previewLanes(),
      go: function () { window.SalishRuns && window.SalishRuns.open(); } });
    out.push({ t: "Rigs and knots, drawn step by step", p: (nRigs ? nRigs + " knots and rigs" : "Knots and rigs") + ", each a labeled drawing with a step-by-step carousel and sources.", pv: previewRig(),
      go: function () { window.SalishRigs && window.SalishRigs.open({ tab: "rigs" }); } });
    out.push({ t: "Free, no login, private", p: "No account, no ads. Long-press the water to save a waypoint: it stays on this device, and Send to my boat gives you a GPX file.", pv: previewPhone(),
      go: function () { var m = map(); if (m) { var c = m.getCenter(); showWaypoint(c.lat, c.lng); } } });
    return out;
  }
  function previewHot() {
    // Contour plate schematic in §25.10 colored pencil (cyan water contour wash + gold hotspot ring; zero invented numbers)
    return '<svg class="st-chalk-plate" viewBox="0 0 300 132" aria-hidden="true">' + bbFrame(300, 132) +
      '<path d="M18 106c44-22 88-30 136-22s84-2 128-18L282 120L18 120Z" class="pencil-water-ebb"/>' +
      '<path d="M18 106c44-22 88-30 136-22s84-2 128-18" class="chalk-leader"/>' +
      '<path d="M18 86c44-24 88-32 136-24s84-2 128-18" class="chalk-ink"/>' +
      '<path d="M18 66c44-22 88-30 136-22s84-2 128-18" class="chalk-cyan-line" stroke-dasharray="4 3"/>' +
      '<circle cx="116" cy="58" r="11" class="pencil-gold"/>' +
      '<circle cx="116" cy="58" r="3.5" class="pencil-gold-dot"/>' +
      '<line x1="127" y1="53" x2="178" y2="31" class="chalk-leader"/>' +
      '<text x="184" y="35" class="chalk-label">RECON</text>' +
      '<text x="282" y="106" text-anchor="end" class="chalk-unit">CONTOUR</text></svg>';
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
    var acts = panel.querySelector(".ly-head-acts");
    var b = document.createElement("button");
    b.type = "button";
    b.className = "dl-about";
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>About';
    b.setAttribute("aria-label", "About SalishTides: why anglers switch");
    b.addEventListener("click", function () { closePanels(); openWelcome(); hideWelcomePill(); });
    if (acts) {
      acts.insertBefore(b, acts.firstChild);
    } else {
      var h2 = panel.querySelector("h2");
      if (h2) {
        var head = document.createElement("div");
        head.className = "dl-head";
        h2.parentNode.insertBefore(head, h2);
        head.appendChild(h2);
        head.appendChild(b);
      }
    }
    var lab = document.createElement("label");
    lab.className = "ly-row";
    lab.innerHTML = '<i class="ly-key ly-wp" aria-hidden="true"></i><span class="ly-tx"><b>My waypoints <span class="wp-n"></span></b><small>On this device</small></span><input type="checkbox" id="wpLayer" class="ly-sw" checked>';
    var target = panel.querySelector('[data-group="places"] .ly-list') || panel.querySelector('[data-group="map"] .ly-list');
    if (target) target.appendChild(lab);
    else panel.appendChild(lab);
    lab.querySelector("input").addEventListener("change", function (e) { pinsVisible(e.target.checked); emptySoon(); });
    countWp();
  }

  // ---------- floating panels close when the user goes back to the map ----------
  function closePanels() {
    if (phone()) {
      var lb = document.getElementById("layersBtn"), lp = document.getElementById("layers");
      if (lb && lp && !lp.hidden) lb.click();
    }
    var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
    if (ws && wp && !wp.hidden) ws.click();
  }

  // ---------- private waypoints ----------
  function isValidWp(w, now) {
    if (!w || typeof w !== "object" || Array.isArray(w)) return false;
    if (typeof w.id !== "string" || !w.id) return false;
    if (!Number.isFinite(w.lat) || !Number.isFinite(w.lon)) return false;
    if (Math.abs(w.lat) > 85.051129 || Math.abs(w.lon) > 180) return false;
    var exp = w.expires_utc != null ? Date.parse(w.expires_utc) : (typeof w.expiresAt === "number" ? w.expiresAt : (w.expiresAt != null ? Number(w.expiresAt) : NaN));
    if (Number.isFinite(exp) && exp <= now) return false;
    return true;
  }
  function readWps() { try { var a = JSON.parse(lsGet(WP_KEY) || "[]"), now = Date.now(); return Array.isArray(a) ? a.filter(function (w) { return isValidWp(w, now); }) : []; } catch (e) { return []; } }
  var wps = readWps();
  var pins = {}, tempPin = null, pinsOn = true;
  function saveWps(next, card) {
    try {
      var json = JSON.stringify(next);
      localStorage.setItem(WP_KEY, json);
      if (localStorage.getItem(WP_KEY) !== json) throw Error("write not verified");
    } catch (e) {
      var feedback = card.querySelector(".wp-ok");
      if (feedback) {
        clearTimeout(feedback._t);
        feedback.textContent = "Could not confirm this change. Check device storage and retry.";
        feedback.setAttribute("role","alert");
        feedback.classList.remove("gone");
        feedback.hidden = false;
      }
      return false;
    }
    wps = next;
    countWp();
    return true;
  }
  // Spot cards (recon.js) and My Water write the same list. Take their change at once, or the next save here would erase it.
  function syncWps() {
    var had = wps;
    wps = readWps().map(function (w) { return Object.assign(had.filter(function (x) { return x.id === w.id; })[0] || {}, w); });
    Object.keys(pins).forEach(function (id) { if (!wps.some(function (w) { return w.id === id; })) { pins[id].remove(); delete pins[id]; } });
    wps.forEach(function (w) {
      if (pins[w.id]) {
        if (pins[w.id].setLngLat) pins[w.id].setLngLat([w.lon, w.lat]);
        var el = pins[w.id].getElement && pins[w.id].getElement();
        if (el) el.setAttribute("aria-label", "My waypoint: " + w.name);
      } else addPin(w);
    });
    countWp();
  }
  window.addEventListener("salish:waypoints", syncWps);
  window.addEventListener("storage", function (e) { if (e.key === WP_KEY || e.key === null) syncWps(); });
  function countWp() { var n = document.querySelector("#layers .wp-n"); if (n) n.textContent = wps.length ? "(" + wps.length + ")" : ""; }
  function ddm1(v, pos, neg) {
    // Round to the printed 0.001′ first, so 46° 59.9996′ reads 47° 00.000′, never "46° 60.000′".
    var t = Math.round(Math.abs(v) * 60000), d = Math.floor(t / 60000), m = (t - d * 60000) / 1000;
    return d + "° " + (m < 10 ? "0" : "") + m.toFixed(3) + "′ " + (v >= 0 ? pos : neg);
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
      if (!s || s.status !== "ok" || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return;
      var d = nm(lat, lon, s.lat, s.lon);
      if (!best || d < best.d) best = { id: id, s: s, d: d };
    });
    return best;
  }
  function depthBox(lat, lon) {
    var b = bandAt(lat, lon), on = document.querySelector('input[data-layer="bands"]');
    if (b) return '<div class="wp-depth"><b>' + esc(b.text) + "</b> below MLLW<small>Depth band from NOAA BlueTopo survey data on an 8 m grid. Edges are good to about ±1 ft (±2 ft in Admiralty Inlet and the eastern Strait, where no tide station ties MLLW to NAVD88; more in deep water). Planning only — not for navigation.</small></div>";
    var covered = (lat >= 47.25 && lat <= 48.2 && lon >= -122.8 && lon <= -122.25) || (lat >= 47.95 && lat <= 48.85 && lon >= -124.8 && lon <= -122.2);
    return '<div class="wp-depth">' + (covered && on && !on.checked ? "Depth band not loaded" : "No depth band here") +
      "<small>" + (covered ? "Read the NOAA chart soundings (ft MLLW)." : "Survey bands cover US waters of Puget Sound, the Strait and the San Juans; read the NOAA chart soundings here.") + "</small>" +
      (covered && on && !on.checked ? '<button type="button" class="wp-bands">Show depth bands</button>' : "") + "</div>";
  }
  function wpHTML(lat, lon, saved) {
    var near = nearestStation(lat, lon), cur = "";
    if (near) {
      var st = window.SalishCurrentState && window.SalishCurrentState(near.id);
      cur = '<div class="sub">Nearest current station: <button type="button" class="wp-st" data-st="' + esc(near.id) + '">' + esc(near.s.spot) + " ▸</button> · " + near.d.toFixed(1) + " nm" +
        " · " + esc(currentSummary(st, near.s)) + "</div>";
    }
    var name = saved ? saved.name : "Waypoint " + (wps.length + 1);
    return '<div class="wp-top"><button class="x" aria-label="Close">×</button><span class="chip wp">' + (saved ? "MY WAYPOINT" : "DROPPED PIN") + "</span><h3>" + esc(name) + "</h3></div>" +
      '<div class="body"><div class="sub wp-coord">' + esc(ddm(lat, lon)) + "</div>" + cur + '<div class="wp-dbox">' + depthBox(lat, lon) + "</div>" +
      '<label class="wp-name">Name<input type="text" maxlength="40" value="' + esc(name) + '"></label>' +
      '<div class="wp-acts">' + (saved ? "" : '<button type="button" class="go wp-save">Save on this device</button>') +
      '<button type="button" class="wp-gpx' + (saved ? " go" : "") + '">Send to my boat (GPX)</button>' + (saved ? '<button type="button" class="del wp-del">Delete</button>' : "") + "</div>" +
      '<p class="wp-ok" hidden></p>' +
      '<p class="src">Private: kept only in this browser, never uploaded or shared. Planning only — not for navigation.</p></div>';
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
    var desc = (b ? "Depth band " + b.text + " below MLLW (NOAA BlueTopo). " : "") + "From SalishTides. Planning only — not for navigation.";
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      "  <metadata><name>" + x(w.name) + "</name><desc>Planning only — not for navigation.</desc><time>" + t + "</time></metadata>\n" +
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
    el.addEventListener("click", function (e) { e.stopPropagation(); showWaypoint(w.lat, w.lon, w); });
    pins[w.id] = new maplibregl.Marker({ element: el }).setLngLat([w.lon, w.lat]).addTo(m);
    el.setAttribute("aria-label", "My waypoint: " + w.name);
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
      if (cur) {
        var edit = Object.assign({}, cur, {name:nameNow()});
        if (!saveWps(wps.map(function (w) { return w.id === edit.id ? edit : w; }), card)) {
          if (h3) h3.textContent = cur.name;
          return;
        }
        cur.name = edit.name;
        var p = pins[cur.id];
        if (p) p.getElement().setAttribute("aria-label", "My waypoint: " + cur.name);
      }
    });
    var body = card.querySelector(".body");
    if (body) body.addEventListener("click", function (e) { // .body is rebuilt with each card, so no stale listeners
      if (e.target.closest(".wp-save")) {
        cur = { id: "w" + Date.now().toString(36), name: nameNow(), lat: +lat.toFixed(6), lon: +lon.toFixed(6), t: new Date().toISOString() };
        if (!saveWps(wps.concat([cur]), card)) { cur = null; return; }
        clearTemp(); addPin(cur);
        e.target.closest(".wp-save").remove();
        card.querySelector(".wp-top .chip").textContent = "MY WAYPOINT";
        flash(card, "Saved on this device");
      } else if (e.target.closest(".wp-gpx")) {
        gpx({ name: nameNow(), lat: lat, lon: lon });
        flash(card, "GPX file ready: open it in your plotter's app or copy it to its card");
      } else if (e.target.closest(".wp-del") && cur) {
        if (!saveWps(wps.filter(function (w) { return w.id !== cur.id; }), card)) return;
        if (pins[cur.id]) { pins[cur.id].remove(); delete pins[cur.id]; }
        if (window.SalishCloseCard) window.SalishCloseCard();
      } else if (e.target.closest(".wp-st")) {
        var stId = e.target.closest(".wp-st").getAttribute("data-st");
        if (stId && window.SalishOpenCurrent) window.SalishOpenCurrent(stId);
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
        else if (d === "home" && m) {
          var view = pugetHome();
          m.flyTo({ center: view.center, zoom: view.zoom, duration: 900 });
        }
        else if (d === "search") openSearch();
        emptySoon();
      });
    }
    var card = document.getElementById("card");
    var n = inView(), on = overlayToggles().filter(function (b) { return b.checked; });
    var html = "";
    if (n === 0 && (!card || card.hidden)) {
      var picks = pickNames(), bands = document.querySelector('input[data-layer="bands"]'), m = map();
      var center = pugetHome().center;
      var home = m && (m.getZoom() < 7.5 || nm(m.getCenter().lat, m.getCenter().lng, center[1], center[0]) > 60);
      if (!on.length) html = "<span>The map is clear. Turn on currents for slack times.</span><button type=\"button\" data-do=\"currents\">Turn on currents</button>";
      else if (picks.length && bands && !bands.checked && picks[0].range && !home) html = "<span>Nothing marked here. See " + esc(picks[0].name) + " water (" + picks[0].range[0] + "–" + picks[0].range[1] + " ft) on the depth bands.</span><button type=\"button\" data-do=\"bands\">Show depth bands</button>";
      else if (home) html = "<span>Nothing marked out here.</span><button type=\"button\" data-do=\"home\">Back to Puget Sound</button>";
      else html = "<span>Nothing marked in this view.</span><button type=\"button\" data-do=\"zoom\">Zoom out</button><button type=\"button\" data-do=\"search\">Search</button>";
    }
    if (html) { if (hint.innerHTML !== html) hint.innerHTML = html; hint.hidden = false; }
    else hint.hidden = true;
  }

  function pugetHome() {
    return window.SalishStart && window.SalishStart.coreCamera ? window.SalishStart.coreCamera(window.innerWidth) :
      { center: [-122.46, 47.80], zoom: window.innerWidth < 900 ? 8.6 : 9.25 };
  }

  // ---------- declutter ----------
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
    window.addEventListener("salish:predictions", function () {
      emptySoon();
      // The sheet can open before the deferred station feed arrives. Refresh
      // the current query without keeping a keyboard index into the old list.
      if (ui && ui.input.value.trim()) { ui.kb = -1; render(); }
    });
    // Show the local pin only if the visitor has stayed on its opening view.
    var id = window.SalishOpeningWaypoint;
    if (id) {
      window.SalishOpeningWaypoint = null;
      var w = wps.find(function (p) { return p.id === id; }), center = m.getCenter();
      if (w && !m.isMoving() && Math.abs(center.lng - w.lon) < 0.00001 &&
          Math.abs(center.lat - w.lat) < 0.00001 && m.getZoom() === 12) {
        showWaypoint(w.lat, w.lon, w);
        return;
      }
    }
    if (!lsGet(WELCOME_KEY)) showWelcomePill();
  }
  function wire() { wireBrand(); wirePanel(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
  if (window.SalishReady) onReady(); else window.addEventListener("salish:ready", onReady);

  window.SalishSearch = { open: function (q) { openSearch(q); }, close: function () { closeSearch(); }, register: register, providers: function () { return providers.map(function (p) { return p.name; }); } };
  window.SalishWelcome = { open: openWelcome, close: closeWelcome };
  window.SalishWaypoints = { list: function () { return wps.slice(); }, show: showWaypoint };
})();
