// Global 48 px masthead — Salish Tides field guide edition.
// 4 primary destinations: Chart (./map), Book (./read.html), Dock (./community.html), My Water (./my-water).
// Preserves Search (Ctrl+K), Light | Dark theme pill, map tools (Layers, Runs), legacy routes in More sheet, and #fish/#water/#search/#rigs deep links.
(function () {
  // Resolve against this script, including on /spots/<name>/ and project subpaths.
  var base = new URL("./", document.currentScript && document.currentScript.src || location.href);
  var nested = base.pathname !== new URL("./", location.href).pathname;
  function local(path) { return nested ? new URL(path, base).href : path; }
  if (base.origin === location.origin && navigator.serviceWorker && navigator.serviceWorker.register) {
    navigator.serviceWorker.register(new URL("sw.js", base).href, {scope: base.pathname}).catch(function () {});
  }
  var nav = document.querySelector(".stnav"), menuBtn = document.getElementById("stnavBtn");
  if (!nav || !menuBtn) return;
  function isOpen() { return nav.hasAttribute("data-open"); }
  function setOpen(open) { nav.toggleAttribute("data-open", !!open); menuBtn.setAttribute("aria-expanded", String(!!open)); }
  menuBtn.addEventListener("click", function () { setOpen(!isOpen()); });
  nav.addEventListener("click", function (e) { if (e.target.closest(".stnav-list") && isOpen()) setOpen(false); });
  nav.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) { e.stopPropagation(); setOpen(false); menuBtn.focus(); } });
  document.addEventListener("pointerdown", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });
  document.addEventListener("focusin", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });

  // ---- Right-hand cluster: Search (Ctrl+K), then the Light | Dark pill. theme.js sets pre-paint theme ----
  var tools = nav.querySelector(".stnav-tools");
  if (!tools) { tools = document.createElement("div"); tools.className = "stnav-tools"; nav.appendChild(tools); }
  var searchBtn = document.getElementById("searchBtn");
  function openSearch() { if (searchBtn) searchBtn.click(); else location.href = local(window.SalishPlan ? window.SalishPlan.url("./map#search") : "./map#search"); }
  if (!searchBtn) {
    var sLink = document.createElement("a"); sLink.className = "stnav-search"; sLink.href = local("./map#search");
    sLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Search</span>';
    tools.insertBefore(sLink, tools.firstChild);
  }
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  });
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z"/></svg>';
  var pill = document.createElement("div"); pill.className = "stnav-theme"; pill.setAttribute("role", "group"); pill.setAttribute("aria-label", "Colour theme");
  pill.innerHTML = '<button type="button" data-theme="light" aria-label="Light theme" aria-pressed="false">' + SUN + "<span>Light</span></button>" +
    '<button type="button" data-theme="dark" aria-label="Dark theme" aria-pressed="false"><span>Dark</span>' + MOON + "</button>";
  function setTheme(next) {
    if (window.SalishTheme && typeof window.SalishTheme.set === "function") return window.SalishTheme.set(next);
    document.documentElement.dataset.theme = next;
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", next === "light" ? "#12362F" : "#0A1A17");
    try { localStorage.setItem("st_theme", next); } catch (e) {}
    syncTheme(next);
    try { window.dispatchEvent(new CustomEvent("salish:theme", { detail: { theme: next } })); } catch (e) {}
  }
  function syncTheme(mode) {
    for (var i = 0; i < pill.children.length; i++) pill.children[i].setAttribute("aria-pressed", String(pill.children[i].getAttribute("data-theme") === mode));
    var rows = document.querySelectorAll('.zmore [data-z="light"], .zmore [data-z="dark"]');
    for (var j = 0; j < rows.length; j++) rows[j].setAttribute("aria-pressed", String(rows[j].getAttribute("data-z") === mode));
  }
  pill.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-theme]");
    if (b && b.getAttribute("aria-pressed") !== "true") setTheme(b.getAttribute("data-theme"));
  });
  tools.appendChild(pill);
  syncTheme(document.documentElement.dataset.theme || "light");
  window.addEventListener("salish:theme", function (e) { if (e && e.detail && e.detail.theme) syncTheme(e.detail.theme); });

  // Map-only shortcuts for existing #fish, #rigs, #water (typical runs) and #search deep links.
  var sheet = document.getElementById("sheet"), water = document.getElementById("navWater"), fish = document.getElementById("fishBtn");
  if (sheet && water) {
    water.addEventListener("click", function () {
      if (window.innerWidth < 900) { if (window.SalishSheet) window.SalishSheet.open("half"); }
      else if (document.getElementById("hotToggle")) document.getElementById("hotToggle").click();
    });
    var sync = function () {
      water.setAttribute("aria-expanded", String(window.innerWidth < 900 ? sheet.classList.contains("half") || sheet.classList.contains("open") : sheet.classList.contains("desk-open")));
    };
    new MutationObserver(sync).observe(sheet, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", sync);
    sync();
    if (fish) {
      new MutationObserver(function () {
        if (fish.getAttribute("aria-expanded") === "false") setTimeout(function () { if (document.activeElement === document.body && searchBtn) searchBtn.focus(); }, 300);
      }).observe(fish, { attributes: true, attributeFilter: ["aria-expanded"] });
    }
    function deepLink() {
      var h = location.hash, visit = deepLink.pending = {};
      if (h !== "#fish" && h !== "#water" && h !== "#search" && h !== "#rigs") return;
      var target = h === "#water" ? water : h === "#search" ? document.getElementById("searchBtn") : fish, tries = 0;
      (function go() {
        if (location.hash !== h || visit !== deepLink.pending) return;
        if (h === "#rigs") {
          if (window.SalishRigs && window.SalishRigs.open) return window.SalishRigs.open();
        } else if (target && (h === "#search" ? window.SalishSearch : h === "#water" ? window.SalishSheet : window.SalishSpecies)) {
          return target.click();
        }
        if (++tries < 80) setTimeout(go, 100);
      })();
    }
    var wait = document.getElementById("searchWait");
    var early = wait && wait.showPopover && wait.querySelector("input");
    if (early && searchBtn) {
      searchBtn.addEventListener("click", function () {
        if (early.isConnected && wait.matches(":popover-open")) early.focus();
      });
      if (wait.matches(":popover-open")) early.focus();
      wait.addEventListener("beforetoggle", function (e) {
        searchBtn.setAttribute("aria-expanded", String(e.newState === "open"));
        if (e.newState === "closed") early.value = "";
      });
      early.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); wait.hidePopover(); searchBtn.focus(); }
      });
      early.addEventListener("input", function prime() {
        if (early.value.trim().length < 2 || !window.fetchOnce) return;
        early.removeEventListener("input", prime);
        ["./data/waters.json", "./data/places.geojson"].forEach(function (url) {
          window.fetchOnce(url).catch(function () { /* The provider retries on open. */ });
        });
      });
    }
    if (early && searchBtn && location.hash === "#search" && !window.SalishStart) wait.showPopover();
    else if (document.readyState === "loading") {
      var initial = deepLink.pending = {};
      document.addEventListener("DOMContentLoaded", function () {
        if (deepLink.pending === initial) deepLink();
      }, { once: true });
    }
    else deepLink();
    ["pointerdown", "keydown", "pagehide", "salish:activity"].forEach(function (name) {
      window.addEventListener(name, function () { deepLink.pending = null; }, true);
    });
    window.addEventListener("hashchange", deepLink);
  }

  // ---- Unified 6-tab desktop nav: Chart, Book, Dock, Gear, Charters, My Water ----
  var MAP = !!document.getElementById("map"), root = base.pathname, here = location.pathname.replace(root, "/");
  var navList = nav.querySelector(".stnav-list");
  var primaryBook = nav.querySelector('.stnav-list a[href="./book.html"], .stnav-list a[href="./book.html?from_map=1"]');
  if (primaryBook) primaryBook.setAttribute("href", "./read.html" + (MAP ? "?from_map=1" : ""));
  if (here === "/index.html") here = "/";
  function cur(p) { return here === p ? ' aria-current="page"' : ""; }
  if (navList && typeof navList.querySelector === "function") {
    var hasGear = !!navList.querySelector('a[href*="gear.html"], a[href="./gear"], a[href="./coming-soon.html"]');
    var hasCharters = !!navList.querySelector('a[href*="charters.html"], a[href="./charters"]');
    var myWaterLi = (navList.querySelector('a[href*="my-water"]') || {}).parentElement || null;
    if (!hasGear) {
      var liG = document.createElement("li");
      liG.innerHTML = '<a href="' + local("./gear.html") + '"' + (cur("/gear.html") || cur("/gear") || cur("/coming-soon.html")) + ">Gear</a>";
      if (myWaterLi) navList.insertBefore(liG, myWaterLi); else navList.appendChild(liG);
    }
    if (!hasCharters) {
      var liC = document.createElement("li");
      liC.innerHTML = '<a href="' + local("./charters.html") + '"' + (cur("/charters.html") || cur("/charters")) + ">Charters</a>";
      if (myWaterLi) navList.insertBefore(liC, myWaterLi); else navList.appendChild(liC);
    }
  }
  var I = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5 12 3.5l8.5 7v9a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1v-9Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2Zm0 0v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    dock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17h16M7 17V9l5-3 5 3v8M10 17v-4h4v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.7 12 3.5 12 3.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m5 0h2M4 12h2.5m5 0h8.5M4 17h10m5 0h1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>',
    boat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15h16l-2 4H6l-2-4Zm8-12v12M12 3l6 8H6l6-8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    layers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" fill="currentColor" opacity=".9"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 3v4M8 3v4M3.5 10h17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  var dock = document.createElement("nav"); dock.className = "zdock"; dock.setAttribute("aria-label", "Sections");
  dock.innerHTML =
    '<a href="./map"' + (cur("/map") || cur("/map.html")) + ">" + I.map + "<span>Chart</span></a>" +
    '<a href="./read.html' + (MAP ? "?from_map=1" : "") + '"' + (cur("/read.html") || cur("/read") || cur("/book.html") || cur("/book")) + ">" + I.book + "<span>Book</span></a>" +
    '<a href="./community.html"' + (cur("/community.html") || cur("/community")) + ">" + I.dock + "<span>Dock</span></a>" +
    '<a href="./my-water"' + (cur("/my-water") || cur("/my-water.html")) + ">" + I.drop + "<span>My Water</span></a>" +
    '<button type="button" data-z="more" aria-haspopup="dialog" aria-expanded="false" aria-controls="zMore">' + I.more + "<span>More</span></button>";
  document.body.appendChild(dock);
  if (!MAP) document.body.classList.add("zdock-body");
  var more = document.createElement("div"); more.id = "zMore"; more.className = "zmore"; more.hidden = true;
  more.setAttribute("role", "dialog"); more.setAttribute("aria-modal", "true"); more.setAttribute("aria-label", "More");
  more.innerHTML = '<div class="zmore-bk" data-z="close"></div><div class="zmore-sh"><h2>More</h2>' +
    '<a href="./"' + cur("/") + ">" + I.home + "<span>Home</span></a>" +
    '<a href="./derbies.html"' + (cur("/derbies.html") || cur("/derbies")) + ">" + I.cal + "<span>Derbies</span></a>" +
    '<a href="./charters.html"' + cur("/charters.html") + ">" + I.boat + "<span>Charters</span></a>" +
    '<a href="./gear.html"' + (cur("/gear.html") || cur("/gear") || cur("/coming-soon.html")) + ">" + I.gear + "<span>Gear &amp; Tackle</span></a>" +
    (MAP ? '<button type="button" data-z="runs">' + I.cal + "<span>Run calendar</span></button>" : "") +
    (MAP ? '<button type="button" data-z="layers">' + I.layers + "<span>Layers</span></button>" : "") +
    "<h2>Theme</h2>" +
    '<button type="button" data-z="light" aria-pressed="false">' + SUN + "<span>Light theme</span></button>" +
    '<button type="button" data-z="dark" aria-pressed="false">' + MOON + "<span>Dark theme</span></button></div>";
  if (nested) {
    [dock, more].forEach(function (section) {
      section.querySelectorAll("a[href]").forEach(function (a) { a.setAttribute("href", local(a.getAttribute("href"))); });
    });
    nav.querySelectorAll(".stnav-list a[href]").forEach(function (a) {
      if (a.pathname === root + "book.html") a.setAttribute("href", local("./read.html"));
    });
  }
  document.body.appendChild(more);
  syncTheme(document.documentElement.dataset.theme || "light");
  var moreBtn = dock.querySelector('[data-z="more"]'), moreFocus = null;
  function setMore(open) {
    more.hidden = !open; moreBtn.setAttribute("aria-expanded", String(open));
    if (open) { moreFocus = document.activeElement; more.querySelector(".zmore-sh a, .zmore-sh button").focus(); }
    else if (moreFocus) moreFocus.focus();
  }
  dock.addEventListener("click", function (e) {
    var b = e.target.closest("[data-z]"); if (!b) return;
    setMore(more.hidden);
  });
  more.addEventListener("click", function (e) {
    var t = e.target.closest("[data-z]"); if (!t) return;
    var k = t.getAttribute("data-z");
    if (k === "light" || k === "dark") setTheme(k);
    else if (k === "runs") { var rb = document.querySelector(".rc-btn") || document.getElementById("runsBtn"); if (rb) rb.click(); }
    else if (k === "layers") { var lb = document.getElementById("layersBtn"); if (lb) lb.click(); }
    setMore(false);
  });
  more.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { e.stopPropagation(); return setMore(false); }
    if (e.key !== "Tab" || e.defaultPrevented) return;
    var f = more.querySelectorAll(".zmore-sh a, .zmore-sh button"), first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();

// SW-FRESH-01: reload once if a new service worker takes control within 15 s of navigation before the visitor interacts.
(function () {
  var sw = navigator.serviceWorker, c0 = sw && sw.controller, busy = false, KEY = "st-sw-fresh";
  if (!c0) return;
  function editable(el) { return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.isContentEditable); }
  function on(evs, edit) {
    evs.forEach(function (ev) {
      window.addEventListener(ev, function (e) { if (!edit || editable(e.target)) busy = true; }, { passive: true, capture: true });
    });
  }
  on(["pointerdown", "keydown", "wheel", "touchstart", "click"], false);
  on(["input", "compositionstart", "focusin"], true);
  sw.addEventListener("controllerchange", function () {
    var c = sw.controller;
    if (!c || c === c0 || busy || editable(document.activeElement) || performance.now() > 15000) return;
    try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, "1"); } catch (e) { return; }
    location.reload();
  });
})();

// AO-038.13 universal modal dialog focus-trap + Escape focus-return.
(function () {
  "use strict";
  if (typeof document === "undefined" || typeof window === "undefined" || !document.addEventListener || !window.addEventListener) return;
  var DIALOG_SEL = 'dialog[open], [role="dialog"], [aria-modal="true"], .modal, .sheet-dialog';
  var FOCUS_SEL = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
  var lastOutsideFocus = null;
  var triggerMap = typeof WeakMap === "function" ? new WeakMap() : null;
  var escPending = null;

  function isStyleVisible(el) {
    if (!el || !el.isConnected || el.hidden) return false;
    if (el.getAttribute && el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    if (typeof window.getComputedStyle === "function") {
      try {
        var cs = window.getComputedStyle(el);
        if (cs && (cs.display === "none" || cs.visibility === "hidden")) return false;
      } catch (e) {}
    }
    return true;
  }

  function isDialogOpen(el) {
    if (!isStyleVisible(el)) return false;
    if (el.tagName === "DIALOG" && !el.open) return false;
    if (el.hasAttribute && el.hasAttribute("popover")) {
      try { if (!el.matches(":popover-open")) return false; } catch (e) { return false; }
    }
    var cl = el.classList;
    if (cl && (cl.contains("st-list") || cl.contains("cr-list") || cl.contains("rc") || cl.contains("rg") || cl.contains("spf"))) {
      if (!cl.contains("open") && !el.contains(document.activeElement)) return false;
    } else if (cl && cl.contains("ds")) {
      if (!cl.contains("show") && !el.contains(document.activeElement)) return false;
    } else if (cl && cl.contains("dw-in")) {
      var wrap = el.parentElement;
      if (wrap && wrap.classList && wrap.classList.contains("dw")) {
        if (!wrap.classList.contains("show") && !el.contains(document.activeElement)) return false;
      }
    }
    return true;
  }

  function zRank(el) {
    if (typeof window.getComputedStyle !== "function") return 0;
    try {
      var cur = el, best = 0;
      while (cur && cur.nodeType === 1) {
        var z = parseInt(window.getComputedStyle(cur).zIndex, 10);
        if (!isNaN(z) && z > best) best = z;
        cur = cur.parentElement;
      }
      return best;
    } catch (e) { return 0; }
  }

  function getTopDialog() {
    var nodes = document.querySelectorAll(DIALOG_SEL);
    var best = null, bestZ = -1;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isDialogOpen(el)) continue;
      var z = zRank(el);
      if (!best || z >= bestZ) { best = el; bestZ = z; }
    }
    return best;
  }

  function getFocusables(root) {
    if (!root || !root.querySelectorAll) return [];
    var all = root.querySelectorAll(FOCUS_SEL), out = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!isStyleVisible(el)) continue;
      if (el.closest) {
        var closedDet = el.closest("details:not([open])");
        if (closedDet && !(el.tagName === "SUMMARY" && el.parentElement === closedDet)) continue;
      }
      out.push(el);
    }
    return out;
  }

  function safeFocus(el) {
    if (!el || typeof el.focus !== "function" || !isStyleVisible(el)) return false;
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    return true;
  }

  function restoreFallbackFocus(trigger) {
    if (safeFocus(trigger)) return;
    var fb = document.getElementById("searchBtn") || document.querySelector(".stm-help, .stnav a[href], .stnav button");
    safeFocus(fb);
  }

  document.addEventListener("pointerdown", function (e) {
    var dlg = getTopDialog();
    if (!dlg && e.target && e.target.closest) {
      var ctrl = e.target.closest('button, a[href], input, select, textarea, [tabindex]');
      if (ctrl) lastOutsideFocus = ctrl;
    }
  }, true);

  document.addEventListener("focusin", function (e) {
    var target = e.target;
    var dlg = getTopDialog();
    if (!dlg) {
      if (target && target !== document.body && target !== document.documentElement) lastOutsideFocus = target;
      return;
    }
    if (triggerMap && !triggerMap.has(dlg) && lastOutsideFocus && !dlg.contains(lastOutsideFocus)) {
      triggerMap.set(dlg, lastOutsideFocus);
    }
    if (dlg.getAttribute && dlg.getAttribute("aria-modal") === "true" && target && !dlg.contains(target)) {
      var f = getFocusables(dlg);
      if (f.length) safeFocus(f[0]);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Tab") {
      var dlg = getTopDialog();
      if (!dlg) return;
      var f = getFocusables(dlg);
      if (!f.length) {
        e.preventDefault();
        if (!dlg.hasAttribute("tabindex")) dlg.setAttribute("tabindex", "-1");
        safeFocus(dlg);
        return;
      }
      var first = f[0], last = f[f.length - 1], active = document.activeElement;
      if (!dlg.contains(active)) {
        e.preventDefault();
        safeFocus(e.shiftKey ? last : first);
      } else if (e.shiftKey && (active === first || active === dlg)) {
        e.preventDefault();
        safeFocus(last);
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        safeFocus(first);
      }
      return;
    }
    if (e.key === "Escape") {
      var wxPanel = document.getElementById("wxPanel");
      var topDlg = getTopDialog();
      escPending = {
        wxWasOpen: !!(wxPanel && !wxPanel.hidden),
        dialog: topDlg,
        trigger: (topDlg && triggerMap && triggerMap.get(topDlg)) || lastOutsideFocus
      };
    }
  }, true);

  window.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !escPending) return;
    var snap = escPending;
    escPending = null;
    if (snap.wxWasOpen) {
      var wxPanel = document.getElementById("wxPanel");
      var wxStrip = document.getElementById("wxStrip");
      if (wxPanel && wxPanel.hidden && wxStrip && !wxStrip.hidden) {
        var act = document.activeElement;
        if (!act || act === document.body || act === document.documentElement || wxPanel.contains(act)) {
          safeFocus(wxStrip);
        }
      }
    }
    if (snap.dialog && !isDialogOpen(snap.dialog)) {
      var cur = document.activeElement;
      if (!cur || cur === document.body || cur === document.documentElement || !cur.isConnected || snap.dialog.contains(cur)) {
        restoreFallbackFocus(snap.trigger);
      }
    }
  });

  window.SalishDialogA11y = { getTopDialog: getTopDialog, getFocusables: getFocusables, isDialogOpen: isDialogOpen };
})();

// Shared trip context. Public trip fields may travel in links. The chart
// camera, private waypoints and browser location always stay on the device.
(function () {
  "use strict";
  var reader = /\/read(?:\.html)?$/.test(location.pathname);
  var dock = /\/community(?:\.html)?$/.test(location.pathname);
  if ((!document.querySelector(".plan, #map, #bookSpread") && !reader && !dock) || window.SalishPlan) return;
  var opts = {
    mode: ["shore", "pier", "boat", "clam-beach"],
    target: ["salmon", "coho", "chinook", "shellfish", "crab", "steelhead", "lake-trout", "walleye", "halibut"],
    month: "jan feb mar apr may jun jul aug sep oct nov dec".split(" "),
    area: "edmonds kingston poulsbo golden-gardens ballard silverdale alki bremerton des-moines vashon dash-point point-defiance neah-bay westport potholes-reservoir potholes-state-park glen-williams medicare-beach crab-creek-potholes".split(" "),
    skill: ["first-day", "weekend", "seasoned", "pro"],
    activity: ["all", "shore", "boat", "rivers", "crab", "clam"],
    water: ["fresh", "salt"],
    access: ["shore", "boat"]
  };
  var home = !!document.getElementById("planArea"), map = !!document.getElementById("map");
  var root = new URL("./", location.href), keys = Object.keys(opts);
  var query = new URLSearchParams(location.search), plan = {}, shown = {};
  var fromMap = !map && query.getAll("from_map").length === 1 && query.get("from_map") === "1";
  var pairSpot = "";
  // A My Water lesson may carry the exact id from an independently verified
  // public bookmark. Never promote a raw URL, chart selection or GPS point.
  if (fromMap && window.SalishTripPair && window.SalishTripPair.publicSpot) {
    try { pairSpot = window.SalishTripPair.publicSpot(location.search); } catch (err) {}
  }
  function forecast(raw) {
    return /^\d{13}$/.test(String(raw)) && +raw >= Date.UTC(2000,0) && +raw < Date.UTC(2100,0) ? +raw : null;
  }
  // Home and Book do not load map-intent.js. Keep its calendar validation here
  // too. A month-only plan stays monthly, including after a month change.
  function validIsoDate(day) {
    if (typeof day !== "string" || !/^20\d\d-\d\d-\d\d$/.test(day)) return null;
    var d = new Date(day + "T00:00:00Z");
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== day) return null;
    return { date: day, month: opts.month[d.getUTCMonth()] };
  }
  function parseDateQuery(q) {
    if (window.SalishMapIntent && typeof window.SalishMapIntent.parseDateQuery === "function") {
      return window.SalishMapIntent.parseDateQuery(q);
    }
    var p = q instanceof URLSearchParams ? q : new URLSearchParams(String(q || "").split("#")[0]);
    var dates = p.getAll("date");
    var statuses = p.getAll("date_status");
    var unv = statuses.some(function (s) { return typeof s === "string" && s.trim().toLowerCase() === "unverified"; });
    if (dates.length > 0) {
      if (dates.length > 1) return { state: "unverified", reason: "invalid_date", date: null, month: null };
      var raw = dates[0];
      if (raw === "") return { state: "unverified", reason: "missing_date", date: null, month: null };
      var parsed = validIsoDate(raw);
      if (!parsed || unv) return { state: "unverified", reason: "invalid_date", date: null, month: null };
      var months = p.getAll("month");
      if (months.length > 1) return { state: "unverified", reason: "invalid_date", date: null, month: null };
      if (months.length === 1) {
        var mNorm = String(months[0] || "").trim().toLowerCase();
        if (opts.month.indexOf(mNorm) >= 0 && mNorm !== parsed.month) {
          return { state: "unverified", reason: "invalid_date", date: null, month: null };
        }
      }
      return { state: "valid", date: parsed.date, month: parsed.month };
    }
    if (unv) return { state: "unverified", reason: "invalid_date", date: null, month: null };
    return { state: "absent", date: null, month: null };
  }
  function applyDay(target, day) {
    var parsed = validIsoDate(day);
    if (!parsed) return;
    if (target.month && target.month !== parsed.month) {
      delete target.month;
      delete target.date;
      target.dateStatus = "unverified";
      return;
    }
    target.date = parsed.date;
    target.month = parsed.month;
    delete target.dateStatus;
  }
  function validOpt(k, v) {
    if (typeof v !== "string") return false;
    if (k === "area" && /^ma-(?:[1-9]|1[0-3]|[28]-[12])$/.test(v)) return true;
    return opts[k].indexOf(v) >= 0;
  }
  function filter(raw) {
    var clean = {};
    keys.forEach(function (k) { if (raw && validOpt(k, raw[k])) clean[k] = raw[k]; });
    if (raw && raw.dateStatus === "unverified") {
      delete clean.month;
      clean.dateStatus = "unverified";
    } else if (raw) {
      applyDay(clean, raw.date);
    }
    if (raw && forecast(raw.at)) clean.at = forecast(raw.at);
    return clean;
  }
  function activity(mode) { return mode === "pier" ? "shore" : mode === "clam-beach" ? "clam" : mode; }
  function applyActivity(a) {
    if (plan.water && (a === "shore" || a === "boat") && !plan.access) plan.access = a;
    if (plan.access && !plan.water && a === "rivers") plan.water = "fresh";
    if (plan.water === "fresh") a = "rivers";
    else if (plan.access) a = plan.access;
    else if (plan.water === "salt" && (!a || a === "rivers")) a = "all";
    if (opts.activity.indexOf(a) < 0) return;
    plan.activity = a;
    if (a === "shore" && plan.mode !== "pier") plan.mode = "shore";
    if (a === "boat") plan.mode = "boat";
    if (a === "clam") plan.mode = "clam-beach";
    if (a === "rivers" && plan.access) plan.mode = plan.access;
    else if (a === "rivers" || a === "crab" || a === "all") delete plan.mode;
  }
  keys.forEach(function (k) { if (query.getAll(k).length === 1 && validOpt(k, query.get(k))) plan[k] = query.get(k); });
  if (map && window.SalishIntent && window.SalishIntent.read) {
    var opened = window.SalishIntent.read().plan;
    if (opened.water || opened.access || opened.dateStatus === "unverified") Object.assign(plan, filter(opened));
  }
  var dateInfo = parseDateQuery(query);
  if (dateInfo.state === "valid") {
    plan.date = dateInfo.date;
    plan.month = dateInfo.month;
    delete plan.dateStatus;
  } else if (dateInfo.state === "unverified") {
    delete plan.date;
    delete plan.month;
    plan.dateStatus = "unverified";
  }
  if (query.getAll("at").length === 1 && forecast(query.get("at"))) plan.at = forecast(query.get("at"));
  if (home) {
    var month = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short" }).format(new Date()).toLowerCase();
    shown = { mode: "shore", target: "coho", month: month, skill: "weekend", area: "edmonds" };
    plan = filter(Object.assign(plan, filter(history.state && history.state.salishHome)));
  }
  applyActivity(plan.activity || activity(plan.mode));
  var PRIVATE_HASH_RE = /(?:waypoint|(?:^|[-#])(?:wp|private|pin|gps|lat|lon|lng|token|secret)(?:-|$))/i;
  var RIG_ANCHOR_RE = /^#rig-(?:downrigger-trolling|shore-pier-buzz-bomb|pier-squid|river-slip-float-soft-bead|bank-plunking-3way|lake-dodger-spoon-leech)$/;
  function allowHash(page, raw) {
    if (typeof raw !== "string" || !raw || raw.length > 80 || PRIVATE_HASH_RE.test(raw)) return "";
    if (/^read(?:\.html)?$/.test(page)) {
      if (raw.indexOf("#rig-") === 0) return RIG_ANCHOR_RE.test(raw) ? raw : "";
      return /^#(?:palomar|uni|albright|snell|ch-[a-z0-9-]+|topic-[a-z0-9-]+|[a-z0-9]+-[a-z0-9-]+)$/.test(raw) ? raw : "";
    }
    if (/^book(?:\.html)?$/.test(page)) {
      if (RIG_ANCHOR_RE.test(raw)) return raw;
      return /^#(?:tides-vs-currents|slack-current|salmon-id|topic-[a-z0-9-]+|ch-(?:salt|coast|rivers|lakes|species|rigs|core-rigs|tackle|events|charters|topics)|sec-[a-z0-9-]+)$/.test(raw) ? raw : "";
    }
    if (/^map(?:\.html)?$/.test(page)) {
      return /^#(?:search|water|fish|rigs)$/.test(raw) ? raw : "";
    }
    return "";
  }
  function url(to) {
    var u;
    try { u = new URL(to, root); } catch (e) { return ""; }
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return "";
    var page = u.pathname.slice(root.pathname.length);
    if (!/^(?:index\.html|(?:map|book|read|community)(?:\.html)?)?$/.test(page)) return "";
    var out = new URLSearchParams();
    var trail = /^(book|read|community)/.test(page);
    if (trail && (fromMap || u.searchParams.get("from_map") === "1" || (map && /^community/.test(page)))) out.set("from_map", "1");
    keys.forEach(function (k) { if (plan[k]) out.set(k, plan[k]); });
    if (plan.date) out.set("date", plan.date);
    else if (plan.dateStatus === "unverified") out.set("date_status", "unverified");
    if (plan.at && (trail || /^map/.test(page))) out.set("at", plan.at);
    if (pairSpot && (trail || /^map/.test(page))) out.set("spot", pairSpot);
    var hash = allowHash(page, u.hash);
    return "./" + page + (out.toString() ? "?" + out : "") + hash;
  }
  // Recognize only a canonical local destination, including the planner's
  // allowlisted parameters and an optional known chapter or topic.
  function readingDestination(href) {
    try {
      var u = new URL(href, root);
      if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return false;
      var file = u.pathname.slice(root.pathname.length);
      if (!/^(?:read|book|community)(?:\.html)?$/.test(file)) return false;
      if (u.hash && !allowHash(file, u.hash)) return false;
      return u.href === new URL(url("./" + file + "?from_map=1" + u.hash), root).href;
    } catch (e) { return false; }
  }
  function sync() {
    if (!Object.keys(plan).length && !fromMap && !map) return;
    document.querySelectorAll(".stnav a[href], .zdock a[href], footer a[href], .chapter[href], .bk-pill[href], .bk-back, .dock-contrib-item[href], #card a.rb-pill.book[href], #card .rb-rig-tab-wrap a[data-rig-reading][href], #planBook, #planMap, #peekMap, #peekLayers").forEach(function (a) {
      var to = a.getAttribute("href");
      if (!to || to[0] === "#" || /^\.\/map#map=/.test(to)) return;
      var isCardBook = !!(map && ((a.classList && a.classList.contains("rb-pill") && a.classList.contains("book")) || a.hasAttribute("data-rig-reading")));
      var next = url(isCardBook && !/[?&]from_map=1(?:&|$)/.test(to) ? to.replace(/^(\.\/(?:book|read)(?:\.html)?)(?:\?[^#]*)?/, "$1?from_map=1") : to);
      if (next && next !== to) a.setAttribute("href", next);
      if (fromMap && /^\.\/map(?:\.html)?(?:\?|$)/.test(next) && !next.includes("#")) bindMapReturn(a);
    });
  }
  function set(changes) {
    var delta = filter(changes);
    if (changes.water === "any") {
      delete plan.water;
      delete plan.access;
      applyActivity(activity(changes.mode || plan.mode) || "all");
    }
    if (changes.date === "" || (delta.month && delta.month !== plan.month)) {
      delete plan.date;
      if (delta.dateStatus !== "unverified") delete plan.dateStatus;
    }
    if (delta.date) delete plan.dateStatus;
    Object.assign(plan, delta);
    if (delta.mode || delta.activity) {
      var a = delta.mode ? activity(delta.mode) : delta.activity;
      if (a === "clam" || a === "crab") {
        delete plan.access;
        if (plan.water === "fresh") plan.water = "salt";
      } else if ((plan.water || plan.access) && opts.access.includes(a)) plan.access = a;
      applyActivity(a);
    } else if (delta.water || delta.access) applyActivity(plan.activity);
    if (home) {
      try { history.replaceState(Object.assign({}, history.state, { salishHome: filter(plan) }), ""); } catch (e) { /* links still work */ }
    }
    sync();
    window.dispatchEvent(new CustomEvent("salish:plan", { detail: filter(plan) }));
  }
  // Shared by the illustrated Book and the chapter reader. Public links
  // carry only planner fields. The selected record and camera stay in history.
  var bound = new WeakSet(), saved, trail = null, TRAIL_KEY = "st_map_trail_v1";
  try { if (fromMap) saved = history.state && history.state.stBookMap; } catch (err) {}
  function validTrail(t) {
    return t && typeof t === "object" && Number.isInteger(t.depth) && t.depth >= 1 &&
      t.date === (plan.date || null) && Boolean(t.unv) === (plan.dateStatus === "unverified")
      ? { depth: t.depth, date: t.date, unv: Boolean(t.unv) } : null;
  }
  function readTrailHop() {
    try {
      if (typeof sessionStorage === "undefined" || !sessionStorage) return null;
      var raw = sessionStorage.getItem(TRAIL_KEY);
      sessionStorage.removeItem(TRAIL_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (err) { return null; }
  }
  function writeTrailHop(t) {
    if (!t) return;
    try {
      if (typeof sessionStorage === "undefined" || !sessionStorage) return;
      sessionStorage.setItem(TRAIL_KEY, JSON.stringify({
        fromPath: location.pathname, depth: t.depth, date: t.date, unv: t.unv, ts: Date.now()
      }));
    } catch (err) {}
  }
  function navEntryType() {
    try {
      var entries = typeof performance !== "undefined" && performance && typeof performance.getEntriesByType === "function"
        ? performance.getEntriesByType("navigation") : null;
      return entries && entries[0] && entries[0].type ? entries[0].type : "";
    } catch (err) { return ""; }
  }
  var hasNavApi = !!(window.navigation && window.navigation.currentEntry && window.navigation.entries && window.navigation.traverseTo);
  if (fromMap && !pairSpot && !saved && !hasNavApi) {
    var existingTrail = null;
    try { existingTrail = validTrail(history.state && history.state.stMapTrail); } catch (err) {}
    var hop = readTrailHop();
    if (existingTrail) {
      trail = existingTrail;
    } else if (navEntryType() !== "reload" && (typeof history.length !== "number" || history.length >= 2) &&
        typeof document.referrer === "string" && document.referrer) {
      try {
        var refUrl = new URL(document.referrer);
        if (refUrl.origin === root.origin && refUrl.pathname.startsWith(root.pathname)) {
          var refPage = refUrl.pathname.slice(root.pathname.length);
          if (/^map(?:\.html)?$/.test(refPage)) {
            var refDate = parseDateQuery(refUrl.searchParams);
            if ((refDate.state === "valid" ? refDate.date : null) === (plan.date || null) &&
                (refDate.state === "unverified") === (plan.dateStatus === "unverified")) {
              trail = { depth: 1, date: plan.date || null, unv: plan.dateStatus === "unverified" };
            }
          } else if (/^(?:read|book|community)(?:\.html)?$/.test(refPage) && hop &&
              hop.fromPath === refUrl.pathname && Number.isInteger(hop.depth) && hop.depth >= 1 &&
              hop.date === (plan.date || null) && Boolean(hop.unv) === (plan.dateStatus === "unverified") &&
              typeof hop.ts === "number" && Date.now() - hop.ts >= 0 && Date.now() - hop.ts <= 15000) {
            trail = { depth: hop.depth + 1, date: hop.date, unv: Boolean(hop.unv) };
          }
        }
      } catch (err) {}
      if (trail) {
        try { history.replaceState(Object.assign({}, history.state, { stMapTrail: trail }), ""); } catch (err) {}
      }
    }
    if (trail) {
      window.addEventListener("hashchange", function () {
        try {
          var curT = validTrail(history.state && history.state.stMapTrail);
          if (curT) { trail = curT; return; }
          trail = { depth: trail.depth + 1, date: trail.date, unv: trail.unv };
          history.replaceState(Object.assign({}, history.state, { stMapTrail: trail }), "");
        } catch (err) {}
      });
      window.addEventListener("popstate", function () {
        try {
          var curT = validTrail(history.state && history.state.stMapTrail);
          if (curT) trail = curT;
        } catch (err) {}
      });
      window.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var link = e.target && e.target.closest && e.target.closest("a[href]");
        if (!link || link.target || link.hasAttribute("download") || !readingDestination(link.href)) return;
        var next = new URL(link.href, root);
        if (next.pathname === location.pathname && next.search === location.search) return;
        writeTrailHop(trail);
      });
    }
  }
  if (saved) {
    window.addEventListener("hashchange", function () {
      try { history.replaceState(Object.assign({}, history.state, { stBookMap: saved }), ""); }
      catch (err) {}
    });
    // Browsers without Navigation API carry the local return entry across
    // another same-tab reader/manual/Dock hop, including fragment changes.
    window.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var link = e.target.closest && e.target.closest("a[href]");
      if (!link || link.target || link.hasAttribute("download") || !readingDestination(link.href)) return;
      var next = new URL(link.href, root);
      if (next.pathname === location.pathname && next.search === location.search) return;
      try {
        history.pushState({ stBookMap:saved }, "", next.href);
        e.preventDefault();
        window.location.reload();
      } catch (err) { /* Preserve normal navigation if history is unavailable. */ }
    });
  }
  function bindMapReturn(bk) {
    bk.href = url("./map");
    if (!fromMap || pairSpot || bound.has(bk)) return;
    bound.add(bk);
    function returnFromEntry(e) {
      try {
        if (!saved) {
          var curTrail = validTrail(history.state && history.state.stMapTrail) || trail;
          if (curTrail && typeof history.go === "function" &&
              (typeof history.length !== "number" || curTrail.depth < history.length) &&
              curTrail.date === (plan.date || null) && Boolean(curTrail.unv) === (plan.dateStatus === "unverified")) {
            e.preventDefault();
            history.go(-curTrail.depth);
          }
          return;
        }
        if (!saved.stMapCard || !saved.stMapCamera || !history.pushState) return;
        var dest = new URL("./map", window.location.href), path = saved.stMapCamera.path;
        if (typeof path !== "string") return;
        var q = path.indexOf("?"), name = q < 0 ? path : path.slice(0, q);
        if (name !== dest.pathname && name !== dest.pathname + ".html") return;
        var approved = filter(plan);
        var seen = Object.create(null);
        function safeCardRef(ref) {
          var id = ref && ref.id;
          if (!ref || ref.private || ref.public === false ||
              typeof id !== "string" || id.length > 120 || id.trim() !== id ||
              /(?:waypoint|(?:^|[^a-z])(?:wp|private|pin|gps|lat|lon|lng)(?:[^a-z]|$)|[+-]?\d+\.\d+\s*[,/ ]\s*[+-]?\d+\.\d+)/i.test(id)) return false;
          return ((ref.kind === "water" || ref.kind === "hole" || ref.kind === "station") && /^[a-z0-9][a-z0-9_-]*$/i.test(id)) ||
            (ref.kind === "place" && /^(?:launch|pier|beach):[\p{L}\p{M}0-9:_./ ()\[\]'\u2019,&#-]+$/u.test(id));
        }
        if (q >= 0 && !path.slice(q + 1).split("&").every(function (part) {
          // Public destination in the chart entry must match saved.stMapCard strictly.
          if (part.startsWith("kind=")) {
            var refK = saved.stMapCard;
            if (seen.kind || !safeCardRef(refK)) return false;
            seen.kind = true;
            return part === new URLSearchParams({kind:refK.kind}).toString();
          }
          if (part.startsWith("spot=")) {
            var ref = saved.stMapCard, id = ref.id;
            if (seen.spot || !safeCardRef(ref)) return false;
            seen.spot = true;
            return part === new URLSearchParams({spot:ref.kind + ":" + id}).toString() ||
              part === new URLSearchParams({spot:id}).toString();
          }
          if (/^date=20\d\d-\d\d-\d\d$/.test(part)) {
            if (seen.date || part.slice(5) !== approved.date) return false;
            seen.date = true;
            return true;
          }
          if (part === "date_status=unverified") {
            if (seen.date_status || approved.dateStatus !== "unverified") return false;
            seen.date_status = true;
            return true;
          }
          if (/^at=\d{13}$/.test(part)) {
            if (seen.at || Number(part.slice(3)) !== approved.at) return false;
            seen.at = true;
            return true;
          }
          var m = /^(activity|mode|water|access|view|area|target|month|skill)=([a-z][a-z0-9-]{0,39})$/.exec(part);
          if (!m || seen[m[1]]) return false;
          seen[m[1]] = true;
          if (m[1] === "view") return m[2] === "live" || m[2] === "seasons";
          return m[2] === approved[m[1]];
        })) return;
        if (seen.kind && !seen.spot) return;
        if (!!seen.date !== !!approved.date) return;
        if (!!seen.date_status !== (approved.dateStatus === "unverified")) return;
        history.pushState({ stMapCard: saved.stMapCard, stMapCamera: saved.stMapCamera,
          stModes: saved.stModes }, "", path);
        e.preventDefault();
        window.location.reload();
      } catch (err) {}
    }
    bk.addEventListener("click", function (e) {
      var nav = window.navigation;
      if (bk.target || bk.hasAttribute("download") || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!nav || !nav.currentEntry || !nav.entries || !nav.traverseTo) return returnFromEntry(e);
      var entries = nav.entries(), i = nav.currentEntry.index - 1;
      // Traverse only the contiguous same-origin reading trail. An unrelated
      // page, different trip or opaque history entry ends the search.
      for (; i >= 0; i--) {
        if (!entries[i].url) return;
        var prev = new URL(entries[i].url);
        if (prev.origin !== root.origin || !prev.pathname.startsWith(root.pathname)) return;
        var page = prev.pathname.slice(root.pathname.length), p = prev.searchParams, pd = parseDateQuery(p);
        if ((pd.state === "valid" ? pd.date : null) !== (plan.date || null)) return;
        if ((pd.state === "unverified") !== (plan.dateStatus === "unverified")) return;
        if (/^map(?:\.html)?$/.test(page)) break;
        if (!/^(?:read|book|community)(?:\.html)?$/.test(page) ||
            p.getAll("from_map").length !== 1 || p.get("from_map") !== "1") return;
      }
      if (i < 0) return;
      var back = nav.traverseTo(entries[i].key);
      e.preventDefault();
      back.committed.catch(function (err) { if (err.name !== "AbortError") window.location.assign(bk.href); });
    });
  }
  window.SalishPlan = { bindMapReturn: bindMapReturn, readingDestination: readingDestination,
    get: function () { return Object.assign({}, shown, filter(plan)); }, set: set, url: url, sync: sync };
  if (map) window.addEventListener("salish:activity", function (e) {
    if (!e.detail) return;
    delete plan.water; delete plan.access;
    if (e.detail.area === null) delete plan.area;
    Object.assign(plan, filter(e.detail));
    applyActivity(e.detail.activity);
    sync();
    try { window.dispatchEvent(new CustomEvent("salish:plan", { detail: filter(plan) })); } catch (err) {}
  });
  if (map) window.addEventListener("salish:card", function (e) {
    var card = e.detail && e.detail.el;
    if (!card || !card.querySelectorAll) return;
    card.querySelectorAll('a.rb-pill.book[href^="./book.html"]').forEach(function (a) {
      var hash = a.hash;
      if (/^#(?:ch-rigs|tides-vs-currents|slack-current|salmon-id|topic-[a-z0-9-]+)$/.test(hash))
        a.setAttribute("href", url("./book.html?from_map=1" + hash));
    });
  });
  if (!home && !map && (plan.month || plan.dateStatus === "unverified")) {
    var heading = document.querySelector("#bookSpread .bk-title");
    if (heading) {
      var tag = document.createElement("p");
      tag.className = "bk-subtitle";
      if (plan.dateStatus === "unverified") {
        tag.textContent = "Trip plan · Date unverified";
      } else {
        var words = [plan.water, plan.access || plan.mode, plan.target, plan.date || plan.month, plan.area, plan.skill];
        tag.textContent = "Trip plan · " + words.filter(Boolean).map(function (v) {
          return v === plan.date ? v : v.replace(/-/g, " ").replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
        }).join(" · ");
      }
      heading.appendChild(tag);
    }
  }
  window.addEventListener("pageshow", sync);
  window.addEventListener("load", sync);
  if (!home && !map && !reader && !dock && fromMap) {
    var observer = new MutationObserver(function () {
      if (document.querySelector(".bk-back")) { observer.disconnect(); sync(); }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  sync();
})();

// Fallback history return: when window.navigation is absent, pushState + location.reload()
// shares a document sequence with the previous page so Back/Forward fires a same-document
// popstate with a different pathname. Reload so the destination document mounts cleanly.
(function () {
  var docPath = location.pathname;
  window.addEventListener("popstate", function () {
    if (location.pathname !== docPath) location.reload();
  });
})();
