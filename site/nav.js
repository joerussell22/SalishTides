// Global top bar (DESIGN.md §25.2): the Menu button on narrow screens, and on the map the Field Book / My water links.
(function () {
  var nav = document.querySelector(".stnav"), menuBtn = document.getElementById("stnavBtn");
  if (!nav || !menuBtn) return;
  function isOpen() { return nav.hasAttribute("data-open"); }
  function setOpen(open) { nav.toggleAttribute("data-open", !!open); menuBtn.setAttribute("aria-expanded", String(!!open)); }
  menuBtn.addEventListener("click", function () { setOpen(!isOpen()); });
  // Picking a page link, tapping or moving focus outside the bar, or Esc (focus goes back to the Menu button) all close the menu.
  nav.addEventListener("click", function (e) { if (e.target.closest(".stnav-list") && isOpen()) setOpen(false); });
  nav.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) { e.stopPropagation(); setOpen(false); menuBtn.focus(); } });
  document.addEventListener("pointerdown", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });
  document.addEventListener("focusin", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });

  // ---- the right-hand cluster (master design §4.1): Search, then the Light | Dark pill. theme.js sets the pre-paint theme ----
  var tools = nav.querySelector(".stnav-tools");
  if (!tools) { tools = document.createElement("div"); tools.className = "stnav-tools"; nav.appendChild(tools); }
  var searchBtn = document.getElementById("searchBtn");
  function openSearch() { if (searchBtn) searchBtn.click(); else location.href = window.SalishPlan ? window.SalishPlan.url("./map#search") : "./map#search"; } // Ctrl+K: the map opens its search, any other page goes to the map with it open
  if (!searchBtn) { // a page without the map: Search is a plain link to the map with its search open
    var sLink = document.createElement("a"); sLink.className = "stnav-search"; sLink.href = "./map#search";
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
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", next === "light" ? "#1C343A" : "#0B0E13");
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
  syncTheme(document.documentElement.dataset.theme || "light"); // theme.js sets it before paint; Light is the first visit's default (AO-028.8 §1)
  window.addEventListener("salish:theme", function (e) { if (e && e.detail && e.detail.theme) syncTheme(e.detail.theme); });

  // Map-only shortcuts for existing #fish, #rigs, #water (typical runs) and #search links.
  var sheet = document.getElementById("sheet"), water = document.getElementById("navWater"), fish = document.getElementById("fishBtn");
  if (sheet && water) {
    water.addEventListener("click", function () { // phone: the What's hot sheet; desktop: the left drawer
      if (window.innerWidth < 900) { if (window.SalishSheet) window.SalishSheet.open("half"); }
      else if (document.getElementById("hotToggle")) document.getElementById("hotToggle").click();
    });
    var sync = function () { // the button reads as expanded while the drawer (desktop) or the sheet (phone) is showing
      water.setAttribute("aria-expanded", String(window.innerWidth < 900 ? sheet.classList.contains("half") || sheet.classList.contains("open") : sheet.classList.contains("desk-open")));
    };
    new MutationObserver(sync).observe(sheet, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", sync);
    sync();
    // Deep links have no visible opener. Once the guide has faded out, restore
    // keyboard focus to Search only if the reader did not choose another control.
    new MutationObserver(function () {
      if (fish.getAttribute("aria-expanded") === "false") setTimeout(function () { if (document.activeElement === document.body && searchBtn) searchBtn.focus(); }, 300);
    }).observe(fish, { attributes: true, attributeFilter: ["aria-expanded"] });
    // Wait only for the requested provider. A new hash or gesture cancels an older pending open.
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
    // The native search field is usable before the map engine and add-ons arrive.
    // A canceled initial #search must stay closed when window.load finally fires.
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
      // Start the existing public inventories once the visitor types. Never transmit a search term.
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
      }, { once:true });
    }
    else deepLink();
    ["pointerdown", "keydown", "pagehide", "salish:activity"].forEach(function (name) {
      window.addEventListener(name, function () { deepLink.pending = null; }, true);
    });
    window.addEventListener("hashchange", deepLink);
  }
  // ---- phones, under 900 px (master design §4.1): the five-icon dock and its More sheet. The six tabs live here, so the Menu
  // button and its list step aside (CSS). On the map, Book is the Field Book, and More also holds My water, the Run calendar and
  // Layers (under 353 px the header has no room for its Layers button). ----
  var MAP = !!document.getElementById("map"), root = new URL("./", location.href).pathname, here = location.pathname.replace(root, "/");
  if (here === "/index.html") here = "/";
  function cur(p) { return here === p ? ' aria-current="page"' : ""; }
  var I = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5 12 3.5l8.5 7v9a1 1 0 0 1-1 1h-5v-6h-5v6h-5a1 1 0 0 1-1-1v-9Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2Zm0 0v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m5 0h2M4 12h2.5m5 0h8.5M4 17h10m5 0h1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>',
    boat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15h16l-2 4H6l-2-4Zm8-12v12M12 3l6 8H6l6-8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.7 12 3.5 12 3.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    layers: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" fill="currentColor" opacity=".9"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 3v4M8 3v4M3.5 10h17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  var dock = document.createElement("nav"); dock.className = "zdock"; dock.setAttribute("aria-label", "Sections");
  dock.innerHTML =
    '<a href="./"' + cur("/") + ">" + I.home + "<span>Home</span></a>" +
    '<a href="./map"' + (cur("/map") || cur("/map.html")) + ">" + I.map + "<span>Map</span></a>" +
    '<a href="./book.html' + (MAP ? "?from_map=1" : "") + '"' + (cur("/book.html") || cur("/book")) + ">" + I.book + "<span>Book</span></a>" +
    '<a href="./coming-soon.html"' + cur("/coming-soon.html") + ">" + I.gear + "<span>Gear</span></a>" +
    '<button type="button" data-z="more" aria-haspopup="dialog" aria-expanded="false" aria-controls="zMore">' + I.more + "<span>More</span></button>";
  document.body.appendChild(dock);
  if (!MAP) document.body.classList.add("zdock-body"); // keeps a page's end clear of the dock; the map reserves its own room
  var more = document.createElement("div"); more.id = "zMore"; more.className = "zmore"; more.hidden = true;
  more.setAttribute("role", "dialog"); more.setAttribute("aria-modal", "true"); more.setAttribute("aria-label", "More");
  more.innerHTML = '<div class="zmore-bk" data-z="close"></div><div class="zmore-sh"><h2>More</h2>' +
    '<a href="./charters.html"' + cur("/charters.html") + ">" + I.boat + "<span>Charters</span></a>" +
    '<a href="./my-water"' + (cur("/my-water") || cur("/my-water.html")) + ">" + I.drop + "<span>My water</span></a>" +
    (MAP ? '<button type="button" data-z="runs">' + I.cal + "<span>Run calendar</span></button>" : "") +
    (MAP ? '<button type="button" data-z="layers">' + I.layers + "<span>Layers</span></button>" : "") +
    "<h2>Theme</h2>" +
    '<button type="button" data-z="light" aria-pressed="false">' + SUN + "<span>Light theme</span></button>" +
    '<button type="button" data-z="dark" aria-pressed="false">' + MOON + "<span>Dark theme</span></button></div>";
  document.body.appendChild(more);
  syncTheme(document.documentElement.dataset.theme || "light"); // the sheet's theme rows start in step with the pill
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
    else if (k === "runs") { var rb = document.querySelector(".rc-btn"); if (rb) rb.click(); }
    else if (k === "layers") document.getElementById("layersBtn").click();
    setMore(false);
  });
  more.addEventListener("keydown", function (e) { // Esc closes; Tab and Shift+Tab stay inside while it is open
    if (e.key === "Escape") { e.stopPropagation(); return setMore(false); }
    if (e.key !== "Tab" || e.defaultPrevented) return;
    var f = more.querySelectorAll(".zmore-sh a, .zmore-sh button"), first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();

// SW-FRESH-01: a returning visitor's first page after a deploy comes from the OLD service worker's cache (sw.js serves
// pages cache-first), while the new worker installs and takes control a moment later (skipWaiting + clients.claim). Without
// this, that first visit shows the previous build until the next load. When control passes from the worker that served this
// page to a different one within 15 s of navigation, and the visitor hasn't started using or editing the page, load once more.
// The tab's one reload is spent only when it happens. First-ever visit (no controller) never reloads.
// Limits: a page whose cached nav.js predates this block has no listener (so this works from the deploy after it lands), and a
// handover that lands before this deferred script runs is not seen (the controller is already the new one).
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
  on(["input", "compositionstart", "focusin"], true); // dictation and IME edits send no key or pointer event
  sw.addEventListener("controllerchange", function () {
    var c = sw.controller;
    if (!c || c === c0 || busy || editable(document.activeElement) || performance.now() > 15000) return;
    try { if (sessionStorage.getItem(KEY)) return; sessionStorage.setItem(KEY, "1"); } catch (e) { return; }
    location.reload();
  });
})();

// AO-038.13 universal modal dialog focus-trap + Escape focus-return (#wxPanel -> #wxStrip,
// and Stocking, Creel, Search, Welcome, Waters, Rigs, Runs, Species, More dialogs).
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

// Shared trip context. Only public planner choices travel in links. The map
// clock, chart camera, waypoints, My Water and the browser's location stay out.
(function () {
  "use strict";
  if (!document.querySelector(".plan, #map, #bookSpread") || window.SalishPlan) return;
  var opts = {
    mode: ["shore", "pier", "boat", "clam-beach"],
    target: ["salmon", "coho", "chinook", "shellfish", "crab", "steelhead", "lake-trout", "walleye"],
    month: "jan feb mar apr may jun jul aug sep oct nov dec".split(" "),
    area: "edmonds kingston poulsbo golden-gardens ballard silverdale alki bremerton des-moines vashon dash-point point-defiance".split(" "),
    skill: ["first-day", "weekend", "seasoned", "pro"],
    activity: ["all", "shore", "boat", "rivers", "crab", "clam"]
  };
  var home = !!document.getElementById("planArea"), map = !!document.getElementById("map");
  var root = new URL("./", location.href), keys = Object.keys(opts);
  var query = new URLSearchParams(location.search), plan = {}, shown = {};
  function filter(raw) {
    var clean = {};
    keys.forEach(function (k) { if (raw && opts[k].indexOf(raw[k]) >= 0) clean[k] = raw[k]; });
    return clean;
  }
  function activity(mode) { return mode === "pier" ? "shore" : mode === "clam-beach" ? "clam" : mode; }
  function applyActivity(a) {
    if (opts.activity.indexOf(a) < 0) return;
    plan.activity = a;
    if (a === "shore" && plan.mode !== "pier") plan.mode = "shore";
    if (a === "boat") plan.mode = "boat";
    if (a === "clam") plan.mode = "clam-beach";
    if (a === "rivers" || a === "crab" || a === "all") delete plan.mode;
  }
  keys.forEach(function (k) { if (opts[k].includes(query.get(k))) plan[k] = query.get(k); });
  if (home) {
    var month = new Intl.DateTimeFormat("en-US", { timeZone:"America/Los_Angeles", month:"short" }).format(new Date()).toLowerCase();
    // Examples on Home are display values only. Serializing them would force
    // Shore layers and override the visitor's saved Home Water with Edmonds.
    shown = { mode:"shore", target:"coho", month:month, skill:"weekend", area:"edmonds" };
    Object.assign(plan, filter(history.state && history.state.salishHome));
  }
  applyActivity(plan.activity || activity(plan.mode));
  function url(to) {
    var u;
    try { u = new URL(to, root); } catch (e) { return ""; }
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return "";
    var page = u.pathname.slice(root.pathname.length);
    if (!/^(?:index\.html|map(?:\.html)?|book(?:\.html)?)?$/.test(page)) return "";
    var out = new URLSearchParams();
    if (page.startsWith("book") && u.searchParams.get("from_map") === "1") out.set("from_map", "1");
    keys.forEach(function (k) { if (plan[k]) out.set(k, plan[k]); });
    var hash = /^#(?:search|water|fish|rigs|ch-(?:salt|coast|rivers|lakes|species|rigs)|sec-[1-6]-[0-9])$/.test(u.hash) ? u.hash : "";
    return "./" + page + (out.toString() ? "?" + out : "") + hash;
  }
  function sync() {
    if (!Object.keys(plan).length) return;
    document.querySelectorAll(".stnav a[href], .zdock a[href], footer a[href], .chapter[href], .bk-pill[href], .bk-back, #planBook, #planMap, #peekMap, #peekLayers").forEach(function (a) {
      var to = a.getAttribute("href");
      // Leave hand-authored book camera links, in-page anchors and unrelated pages alone.
      if (!to || to[0] === "#" || /^\.\/map#map=/.test(to)) return;
      var next = url(to);
      if (next && next !== to) a.setAttribute("href", next);
    });
  }
  function set(changes) {
    var delta = filter(changes);
    Object.assign(plan, delta);
    if (delta.mode) plan.activity = activity(delta.mode);
    else if (delta.activity) applyActivity(delta.activity);
    if (home) {
      try { history.replaceState(Object.assign({}, history.state, {salishHome: filter(plan)}), ""); } catch (e) { /* links still work */ }
    }
    sync();
    window.dispatchEvent(new CustomEvent("salish:plan", {detail:filter(plan)}));
  }
  window.SalishPlan = { get:function () { return Object.assign({}, shown, filter(plan)); }, set:set, url:url, sync:sync };
  if (map) window.addEventListener("salish:activity", function (e) {
    if (e.detail) { applyActivity(e.detail.activity); sync(); }
  });
  if (!home && !map && plan.month) {
    var heading = document.querySelector("#bookSpread .bk-title");
    if (heading) {
      var tag = document.createElement("p");
      tag.className = "bk-subtitle";
      var words = [plan.mode, plan.target, plan.month, plan.area, plan.skill];
      tag.textContent = "Trip plan · " + words.filter(Boolean).map(function (v) {
        return v.replace(/-/g," ").replace(/\b[a-z]/g,function (c) { return c.toUpperCase(); });
      }).join(" · ");
      heading.appendChild(tag);
    }
  }
  window.addEventListener("pageshow", sync);
  window.addEventListener("load", sync);
  // book.js inserts Back to Map after this deferred script. Keep its native
  // history traversal intact and update just the fallback destination.
  if (!home && !map && query.get("from_map") === "1") {
    var observer = new MutationObserver(function () {
      if (document.querySelector(".bk-back")) { observer.disconnect(); sync(); }
    });
    observer.observe(document.body, {childList:true, subtree:true});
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
