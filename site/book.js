// SalishTides Reference Manual (/book.html) — manifest-gated dual-theme native plate loader, mobile TOC & lightbox.
(function () {
  "use strict";
  var manifestP = null, SIZES = "(max-width: 1080px) 94vw, 796px";
  function getJSON(url) {
    return fetch(url, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; });
  }
  // Fact gate (site/assets/plates/facts.json, enforced for static pages by
  // scripts/check_plates.py): a plate shows only when its painted text is
  // CLEAR. Missing or unreadable facts fail closed to "coming soon".
  function loadManifest() {
    if (!manifestP) {
      manifestP = Promise.all([getJSON("./assets/plates/manifest.json"), getJSON("./assets/plates/facts.json")])
        .then(function (r) {
          var plates = (r[0] && r[0].plates) || {}, facts = (r[1] && r[1].plates) || {}, ok = {};
          Object.keys(plates).forEach(function (id) {
            if (facts[id] && facts[id].status === "CLEAR") ok[id] = plates[id];
          });
          return { plates: ok };
        });
    }
    return manifestP;
  }
  function buildSrcset(ed, fmt) {
    return Object.keys(ed).map(Number).sort(function (a, b) { return a - b; })
      .filter(function (k) { return ed[k] && ed[k][fmt]; })
      .map(function (k) { return "./" + ed[k][fmt] + " " + (ed[k].w || k) + "w"; }).join(", ");
  }
  function syncPlates() {
    var theme = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
    loadManifest().then(function (m) {
      var plates = (m && m.plates) || {};
      document.querySelectorAll(".bk-plate[data-plate]").forEach(function (fig) {
        var id = fig.getAttribute("data-plate"), img = fig.querySelector("img");
        var avif = fig.querySelector('source[type="image/avif"]'), webp = fig.querySelector('source[type="image/webp"]');
        var entry = plates[id], ed = entry && entry.editions && entry.editions[theme];
        if (!img) return;
        if (!ed || !Object.keys(ed).length) {
          fig.classList.add("is-pending");
          if (avif) avif.srcset = "";
          if (webp) webp.srcset = "";
          img.removeAttribute("src");
          return;
        }
        var fallback = ed["1344"] || ed["960"] || ed["640"] || ed[Object.keys(ed)[0]];
        fig.classList.remove("is-pending");
        if (printState && entry.print_src) {
          if (avif) avif.removeAttribute("srcset");
          if (webp) webp.removeAttribute("srcset");
          img.loading = "eager";
          img.src = "./" + entry.print_src;
          return;
        }
        img.loading = "lazy";
        if (avif) { avif.srcset = buildSrcset(ed, "avif"); avif.sizes = SIZES; }
        if (webp) { webp.srcset = buildSrcset(ed, "webp"); webp.sizes = SIZES; }
        if (entry.alt) img.alt = entry.alt;
        img.onerror = function () { fig.classList.add("is-pending"); };
        img.onload = function () { fig.classList.remove("is-pending"); };
        img.src = "./" + (fallback.webp || fallback.avif);
      });
    });
  }
  // ---- Print edition (book-print.css): Light/parchment, every <details> open, cover edition date. Restored after printing.
  var printState = null, printMedia = null, lastScreen = null;
  function editionDate() {
    var el = document.getElementById("bkEdition");
    if (el) el.textContent = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  }
  function enterPrint() {
    if (printState) return;
    var root = document.documentElement, opened = [];
    // Capture the screen position once, before a print button or the browser
    // expands the reference tables. Subsequent beforeprint events share it.
    var view = printMedia && printMedia.matches && lastScreen || window;
    printState = { theme: root.getAttribute("data-theme"), opened: opened, x: view.scrollX, y: view.scrollY };
    restoring = printState;
    if (typeof syncPlates === "function") syncPlates();
    editionDate();
    document.querySelectorAll("details:not([open])").forEach(function (d) { d.open = true; opened.push(d); });
    // Sources carry every URL a chapter cites, once: list there any link the chapter cites elsewhere (pills, tables, specs).
    var added = [], unlinked = [], recount = [];
    printState.added = added; printState.unlinked = unlinked; printState.recount = recount;
    document.querySelectorAll(".bk-ch").forEach(function (ch) {
      var ul = ch.querySelector(".bk-src ul"); if (!ul) return;
      var seen = {};
      ul.querySelectorAll('a[href^="http"]').forEach(function (a) { seen[a.getAttribute("href")] = 1; });
      ch.querySelectorAll('a[href^="http"]').forEach(function (a) {
        var href = a.getAttribute("href");
        if (seen[href] || a.closest(".bk-src")) return;
        seen[href] = 1;
        var li = document.createElement("li"), link = document.createElement("a");
        link.href = href; link.textContent = a.textContent.replace(/[\s↗▸]+$/, "");
        li.setAttribute("data-print-added", ""); li.appendChild(link); ul.appendChild(li); added.push(li);
      });
      // The summary's "Sources (N)" must count what prints, including the URLs just listed; exitPrint() puts the text back.
      var sum = ch.querySelector(".bk-src > summary"), tn = sum && sum.firstChild;
      if (tn && tn.nodeType === 3 && /Sources \(\d+\)/.test(tn.nodeValue)) {
        var n = ul.querySelectorAll("li").length;
        recount.push([tn, tn.nodeValue]);
        tn.nodeValue = tn.nodeValue.replace(/Sources \(\d+\)/, "Sources (" + n + ")");
      }
    });
    // Relative links (./map, ./derbies.html) mean nothing on paper; drop their href so the PDF holds no host-relative link.
    document.querySelectorAll('.bk-spread a[href]:not([href^="http"])').forEach(function (a) {
      unlinked.push([a, a.getAttribute("href")]); a.removeAttribute("href");
    });
    if (printState.theme !== "light") root.setAttribute("data-theme", "light");
  }
  function exitPrint() {
    if (!printState) return;
    var st = printState; printState = null;
    if (typeof syncPlates === "function") syncPlates();
    st.opened.forEach(function (d) { d.open = false; });
    (st.added || []).forEach(function (li) { li.remove(); });
    (st.recount || []).forEach(function (p) { p[0].nodeValue = p[1]; });
    (st.unlinked || []).forEach(function (p) { p[0].setAttribute("href", p[1]); });
    if (st.theme && st.theme !== "light") document.documentElement.setAttribute("data-theme", st.theme);
    restorePosition(st);
  }
  // Light plates for paper: the button switches first and waits (max 4 s) for plate images before opening the print dialog.
  function printBook() {
    enterPrint();
    syncPlates();
    loadManifest().then(function () {
      var imgs = Array.prototype.filter.call(document.querySelectorAll(".bk-plate:not(.is-pending) img"), function (i) { return i.getAttribute("src") && !i.complete; });
      var waits = imgs.map(function (i) { return new Promise(function (ok) { i.addEventListener("load", ok, { once: true }); i.addEventListener("error", ok, { once: true }); }); });
      return Promise.race([Promise.all(waits), new Promise(function (ok) { setTimeout(ok, 4000); })]);
    }).then(function () { window.print(); });
  }
  function initPrint() {
    editionDate();
    window.addEventListener("beforeprint", enterPrint);
    window.addEventListener("afterprint", exitPrint);
    if (window.matchMedia) {
      var mq = window.matchMedia("print"), on = function (e) { if (e.matches) enterPrint(); else exitPrint(); };
      printMedia = mq;
      // A media-only change can arrive after the shorter paper layout has
      // already clamped scrollY. Retain the last screen coordinates for it.
      window.addEventListener("scroll", function () {
        if (!printState && !mq.matches) lastScreen = { scrollX: window.scrollX, scrollY: window.scrollY };
      }, { passive: true });
      if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
    }
    var pb = document.getElementById("bkPrintBtn");
    if (pb) pb.addEventListener("click", printBook);
  }
  // ---- § section links (#sec-1-0 … #sec-6-2, #sec-a-0; Home's chapter cards link here): a closed reference table opens when
  // its section is the target, and the TOC marks the chapter that holds it. Old #ch-* links keep working as they are.
  // Plates settle after the browser's first jump to the hash, so the section is brought back into view once they have, unless the
  // reader has scrolled, tapped or pressed a key by then.
  var userMoved = false, restoring = null;
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach(function (t) { window.addEventListener(t, function () { userMoved = true; restoring = null; }, { passive: true }); });
  // The browser may adjust scroll after switching back to the screen layout.
  // A gesture, a new print cycle or another history entry takes precedence.
  function restorePosition(saved) {
    function position() {
      if (restoring === saved) window.scrollTo({ left: saved.x, top: saved.y, behavior: "instant" });
    }
    position();
    window.requestAnimationFrame(function () {
      position();
      window.requestAnimationFrame(function () {
        position();
        if (restoring === saved) restoring = null;
      });
    });
  }
  function sectionId() {
    try { return decodeURIComponent(((window.location && window.location.hash) || "").slice(1)); }
    catch (e) { return ""; } // A malformed fragment must not disable the book.
  }
  function openSection() {
    var id = sectionId();
    if (!id) id = "ch-salt";
    if (!/^(sec|ch)-/.test(id)) return;
    var el = document.getElementById(id); if (!el) return;
    if (/^sec-/.test(id)) {
      var d = el.tagName === "DETAILS" ? el : el.closest("details");
      if (d && !d.open) d.open = true;
      el.scrollIntoView();
    }
    markChapter(el);
  }
  function markChapter(el) {
    if (!el) return;
    var ch = el.closest(".bk-ch");
    // The Appendix is a section outside all chapters. Clear the previous marker there.
    if (!ch && el.id !== "sec-a-0") return;
    document.querySelectorAll('.bk-toc-list a[href^="#"]').forEach(function (a) {
      if (ch && a.getAttribute("href") === "#" + ch.id) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  }
  function initSectionHistory() {
    var history = window.history;
    var tables = Array.from(document.querySelectorAll('details.bk-ref[id^="sec-"]'));
    if (!history || !history.pushState || !tables.length) {
      window.addEventListener("hashchange", openSection);
      return;
    }
    // A fragment is the shareable destination. Keep the full set of open tables
    // in this entry only, so Back can undo an opening even after several others.
    function save(push, hash) {
      var ids = tables.filter(function (d) { return d.open; }).map(function (d) { return d.id; });
      var state = Object.assign({}, history.state, {
        salishBook: { tables: ids, x: window.scrollX, y: window.scrollY }
      });
      if (push) history.pushState(state, "", hash);
      else history.replaceState(state, "", hash || window.location.href);
    }
    // Native summary activation covers taps, Enter and Space. A toggle listener
    // would also catch printing, deep links and restoration of earlier entries.
    document.addEventListener("click", function (e) {
      if (printState || e.defaultPrevented || e.button || !e.target.closest) return;
      var link = e.target.closest('a[href]');
      if (link) {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !link.target) save(false);
        return;
      }
      var summary = e.target.closest("summary"), d = summary && summary.parentElement;
      if (tables.indexOf(d) < 0) return;
      var chapter = d.closest(".bk-ch");
      if (!chapter || !chapter.id) return;
      e.preventDefault();
      var current = sectionId() === d.id;
      if (!d.open) save(false);
      d.open = !d.open;
      if (d.open) save(!current, "#" + d.id);
      else save(false, current ? "#" + chapter.id : null);
      markChapter(d);
    });
    // Restore layout on popstate, including for same-URL entries. Recheck once
    // after native scroll restoration and the Resume link's layout have settled.
    function restore(saved) {
      if (!saved || !Array.isArray(saved.tables)) return;
      restoring = saved;
      tables.forEach(function (d) { d.open = saved.tables.indexOf(d.id) >= 0; });
      markChapter(document.getElementById(sectionId() || "ch-salt"));
      restorePosition(saved);
    }
    window.addEventListener("popstate", function (e) {
      restoring = null;
      restore(e.state && e.state.salishBook);
    });
    window.addEventListener("hashchange", function () {
      if (!history.state || !history.state.salishBook) openSection();
    });
    // Save this visit even when no table was opened or the reader leaves
    // through browser controls. A new document may have no popstate event.
    window.addEventListener("pagehide", function () {
      if (!printState && !restoring) save(false);
    });
    var entry = history.state && history.state.salishBook;
    if (entry) restore(entry);
    // Keep the last reading position if the reader scrolls before leaving.
    window.addEventListener("scrollend", function () {
      var saved = history.state && history.state.salishBook;
      if (!printState && !restoring && saved && (saved.x !== window.scrollX || saved.y !== window.scrollY)) save(false);
    });
    // Reapply the original entry after the plate manifest and fonts settle.
    // An explicit new gesture or history destination always takes precedence.
    return function () {
      if (userMoved) return;
      if (entry && history.state && history.state.salishBook) restore(entry);
      else openSection();
    };
  }
  function initMapReturn() {
    if (!window.location || !/[?&]from_map=1(&|$)/.test(window.location.search)) return;
    // Only the map's same-tab click can supply this entry, never a copied link.
    // Carry it across chapter fragments and reloads, without counting history steps.
    var saved = window.history && window.history.state && window.history.state.stBookMap;
    if (saved) window.addEventListener("hashchange", function () {
      try { history.replaceState(Object.assign({}, history.state, { stBookMap: saved }), ""); }
      catch (err) { /* A blocked write leaves the plain Map link available. */ }
    });
    function returnFromEntry(e) {
      try {
        if (!saved || !saved.stMapCard || !saved.stMapCamera || !history.pushState) return;
        var dest = new URL("./map", window.location.href), path = saved.stMapCamera.path;
        if (typeof path !== "string") return;
        var q = path.indexOf("?"), name = q < 0 ? path : path.slice(0, q);
        if (name !== dest.pathname && name !== dest.pathname + ".html") return;
        // Only replay the exact public choices validated by nav.js. A
        // manipulated entry, extra key, pin or camera falls back to the link.
        var approved = window.SalishPlan && window.SalishPlan.get ? window.SalishPlan.get() : {};
        var seen = Object.create(null);
        if (q >= 0 && !path.slice(q + 1).split("&").every(function (part) {
          var m = /^(activity|mode|view|area|target|month|skill)=([a-z][a-z0-9-]{0,39})$/.exec(part);
          if (!m || seen[m[1]]) return false;
          seen[m[1]] = true;
          if (m[1] === "view") return m[2] === "live" || m[2] === "seasons";
          return m[2] === approved[m[1]];
        })) return;
        history.pushState({ stMapCard: saved.stMapCard, stMapCamera: saved.stMapCamera,
          stModes: saved.stModes }, "", path);
        e.preventDefault();
        window.location.reload();
      } catch (err) { /* Direct or unverified visits retain the ordinary Map link. */ }
    }
    var bk = document.createElement("a");
    bk.className = "bk-back";
    bk.href = window.SalishPlan && window.SalishPlan.url ? window.SalishPlan.url("./map") : "./map";
    bk.textContent = "← Back to Map";
    var compact = window.matchMedia("(max-width:1080px)");
    function placeReturn() {
      if (compact.matches) document.querySelector(".stnav").insertBefore(bk, document.getElementById("stnavBtn"));
      else document.querySelector(".bk-toc-head").appendChild(bk);
    }
    placeReturn();
    compact.addEventListener("change", placeReturn);
    // Return to the original visit, including its camera, across chapter jumps.
    // Never put private waypoint IDs, coordinates or stale session data in the link.
    bk.addEventListener("click", function (e) {
      var nav = window.navigation;
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!nav || !nav.currentEntry || !nav.entries || !nav.traverseTo) return returnFromEntry(e);
      var entries = nav.entries(), i = nav.currentEntry.index - 1;
      while (i >= 0 && entries[i].sameDocument) i--;
      if (i < 0 || !entries[i].url) return;
      var prev = new URL(entries[i].url), map = new URL("./map", window.location.href);
      if (prev.origin !== map.origin || (prev.pathname !== map.pathname && prev.pathname !== map.pathname + ".html")) return;
      var back = nav.traverseTo(entries[i].key);
      e.preventDefault();
      back.committed.catch(function (err) { if (err.name !== "AbortError") window.location.assign(bk.href); });
    });
  }
  function init() {
    initMapReturn();
    openSection();
    var settle = initSectionHistory() || function () { if (!userMoved) openSection(); };
    if (document.fonts) document.fonts.ready.then(settle);
    loadManifest().then(function () { setTimeout(settle, 50); });
    if (document.readyState === "complete") setTimeout(settle, 50); else window.addEventListener("load", function () { setTimeout(settle, 50); });
    syncPlates();
    initPrint();
    window.addEventListener("salish:theme", syncPlates);
    new MutationObserver(syncPlates).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    var toc = document.querySelector(".bk-toc"), btn = document.getElementById("bkTocBtn"), links = document.querySelectorAll('.bk-toc-list a[href^="#"]');
    function closeChapters(restore) {
      toc.classList.remove("is-open");
      btn.setAttribute("aria-expanded", "false");
      if (restore) btn.focus({ preventScroll: true });
    }
    if (btn && toc) {
      btn.addEventListener("click", function () {
        if (toc.classList.contains("is-open")) return closeChapters(true);
        toc.classList.add("is-open");
        btn.setAttribute("aria-expanded", "true");
        btn.focus({ preventScroll: true });
      });
      toc.addEventListener("keydown", function (e) {
        if (e.key !== "Escape" || e.defaultPrevented || !toc.classList.contains("is-open")) return;
        e.preventDefault();
        e.stopPropagation();
        closeChapters(true);
      });
    }
    links.forEach(function (a) {
      a.addEventListener("click", function () {
        links.forEach(function (x) { x.removeAttribute("aria-current"); });
        a.setAttribute("aria-current", "true");
        if (toc && btn) closeChapters(false);
      });
    });
    var dlg = document.getElementById("bkZoom"), img = document.getElementById("bkZoomImg"), cap = document.getElementById("bkZoomCap"), x = document.getElementById("bkZoomX");
    if (dlg && img && x) {
      // Both illustration types share this dialog. A touch or assisted click
      // need not focus the opener, so native dialog restoration alone can miss it.
      var opener = null;
      document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".bk-plate-btn, .fb-enlarge");
        if (!b || dlg.open) return;
        var study = b.classList.contains("fb-enlarge");
        var fig = b.closest("figure"), src = b.querySelector("img");
        if (!fig || fig.classList.contains("is-pending") || !src) return;
        if (!dlg.showModal) { if (study) location.href = src.src; return; }
        img.src = src.currentSrc || src.src; img.alt = src.alt;
        var caption = study && fig.querySelector("figcaption");
        if (cap) cap.textContent = caption ? caption.textContent.trim().replace(/\s+/g, " ") : fig.getAttribute("data-title") || "";
        opener = b;
        b.focus({ preventScroll: true });
        dlg.showModal();
      });
      dlg.addEventListener("close", function () {
        if (dlg.open) return;
        if (opener && opener.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true });
        opener = null;
      });
      x.addEventListener("click", function () { dlg.close(); });
      dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
