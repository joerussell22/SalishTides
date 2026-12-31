// Salish Tides Field Book (./book.html) — manifest-gated dual-theme plate loader, unified entry data hydration,
// print edition, section history, mobile TOC, lightbox, and printable pre-trip checklist.
(function () {
  "use strict";
  var manifestP = null, SIZES = "(max-width: 1080px) 94vw, 796px";
  var CHECKLIST_KEY = "salish.book.checklist.v2";

  function getJSON(url) {
    var reference = url === "./data/book_topics.json" || url === "./data/rigs.json";
    return fetch(url, { cache: reference ? "no-cache" : "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }
  function mkEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function safeUrl(u) {
    if (typeof u !== "string") return "";
    if (/^https?:\/\//i.test(u) || /^\.\//.test(u) || /^#/.test(u)) return u;
    return "";
  }

  // Fact gate (site/assets/plates/facts.json, enforced for static pages by
  // scripts/check_plates.py): a plate shows only when its painted text is
  // CLEAR. Missing or unreadable facts fail closed to "Plate under fact review".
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
        var fallback = ed["1280"] || ed["960"] || ed["640"] || ed[Object.keys(ed)[0]];
        fig.classList.remove("is-pending");
        if (avif) { avif.srcset = buildSrcset(ed, "avif"); avif.sizes = SIZES; }
        if (webp) { webp.srcset = buildSrcset(ed, "webp"); webp.sizes = SIZES; }
        if (entry.alt) img.alt = entry.alt;
        img.onerror = function () { fig.classList.add("is-pending"); };
        img.onload = function () { fig.classList.remove("is-pending"); };
        img.src = "./" + (fallback.webp || fallback.avif);
      });
    });
  }

  // ---- Dynamic Field Book content hydration (topics, rigs index, affiliate gate, events, charters)
  function renderTopics(data) {
    var host = document.getElementById("bkTopicsList");
    var status = document.getElementById("bkTopicsStatus");
    if (!host) return [];
    var topics = (data && Array.isArray(data.topics)) ? data.topics : [];
    host.replaceChildren();
    if (!topics.length) {
      if (status) status.textContent = "Unable to load topic entries right now. Reload when online to browse all 25 plain-English topics.";
      return [];
    }
    if (status) status.textContent = topics.length + " topics" + (data.edition_date ? " · Guide edition " + data.edition_date : "");
    topics.forEach(function (t) {
      var d = mkEl("details", "bk-topic-card");
      d.id = "topic-" + t.id;
      d.setAttribute("data-chapter", t.chapter || "");
      var sum = mkEl("summary");
      var wrap = mkEl("span", "bk-topic-sum-text");
      wrap.appendChild(mkEl("small", "", t.chapter_label || t.chapter || "Reference"));
      wrap.appendChild(mkEl("strong", "", t.title || t.id));
      sum.appendChild(wrap);
      sum.appendChild(mkEl("span", "bk-caret", "▾"));
      d.appendChild(sum);

      var body = mkEl("div", "bk-topic-body");
      if (t.lead) body.appendChild(mkEl("p", "bk-lead", t.lead));
      if (Array.isArray(t.quick_facts) && t.quick_facts.length) {
        var facts = mkEl("div", "bk-topic-facts");
        t.quick_facts.forEach(function (qf) {
          var pill = mkEl("span", "bk-topic-fact");
          pill.appendChild(mkEl("strong", "", qf.label + ":"));
          pill.appendChild(document.createTextNode(qf.value));
          facts.appendChild(pill);
        });
        body.appendChild(facts);
      }
      if (Array.isArray(t.sections)) {
        t.sections.forEach(function (sec) {
          var block = mkEl("div", "fb-copy");
          if (sec.heading) block.appendChild(mkEl("h3", "", sec.heading));
          if (sec.body) block.appendChild(mkEl("p", "", sec.body));
          body.appendChild(block);
        });
      }
      if (t.on_water_note) {
        var note = mkEl("div", "bk-callout");
        note.setAttribute("role", "note");
        note.appendChild(mkEl("strong", "", "On the water"));
        note.appendChild(mkEl("p", "", t.on_water_note));
        body.appendChild(note);
      }
      if (Array.isArray(t.rules_links) && t.rules_links.length) {
        var rr = mkEl("div", "bk-rules-row");
        var lbl = mkEl("strong", "", "Check current sources ");
        rr.appendChild(lbl);
        t.rules_links.forEach(function (lnk, idx) {
          var href = safeUrl(lnk.url);
          if (!href) return;
          if (idx > 0) rr.appendChild(document.createTextNode(" · "));
          var a = mkEl("a", "", (lnk.label || href) + " ↗");
          a.href = href; a.target = "_blank";
          a.rel = "noopener noreferrer";
          rr.appendChild(a);
        });
        body.appendChild(rr);
      }
      if (Array.isArray(t.sources) && t.sources.length) {
        var srcBox = mkEl("div", "bk-src");
        var ol = mkEl("ol");
        t.sources.forEach(function (s) {
          var li = mkEl("li"), href = safeUrl(s.url);
          if (href) {
            var a = mkEl("a", "", s.label || href);
            a.href = href; a.target = "_blank";
            a.rel = "noopener noreferrer";
            li.appendChild(a);
          } else {
            li.textContent = s.label || "";
          }
          ol.appendChild(li);
        });
        srcBox.appendChild(mkEl("p", "bk-eyebrow", "Sources (" + t.sources.length + ")"));
        srcBox.appendChild(ol);
        body.appendChild(srcBox);
      }
      if (t.chapter) {
        var back = mkEl("p", "bk-verified");
        var ca = mkEl("a", "", "Read parent chapter: " + (t.chapter_label || t.chapter) + " →");
        ca.href = "#" + t.chapter;
        back.appendChild(ca);
        body.appendChild(back);
      }
      d.appendChild(body);
      host.appendChild(d);
    });
    var filters = document.getElementById("bkTopicFilters");
    if (filters) {
      filters.querySelectorAll("button[data-filter]").forEach(function (x) {
        x.setAttribute("aria-pressed", String(x.classList.contains("is-active")));
      });
      filters.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button[data-filter]");
        if (!b) return;
        var f = b.getAttribute("data-filter");
        filters.querySelectorAll("button[data-filter]").forEach(function (x) {
          x.classList.toggle("is-active", x === b);
          x.setAttribute("aria-pressed", String(x === b));
        });
        host.querySelectorAll(".bk-topic-card").forEach(function (card) {
          card.hidden = f !== "all" && card.getAttribute("data-chapter") !== f;
        });
      });
    }
    return topics;
  }

  function renderRigs(data) {
    var host = document.getElementById("bkRigsList");
    var status = document.getElementById("bkRigsStatus");
    if (!host) return [];
    var items = (data && Array.isArray(data.items)) ? data.items : [];
    host.replaceChildren();
    if (!items.length) {
      if (status) status.textContent = "Open the Interactive Rigs & Knots viewer on the chart to browse step-by-step diagrams.";
      return [];
    }
    if (status) status.textContent = items.length + " rigs and knots. Choose one to read the illustrated steps.";
    items.forEach(function (item) {
      var a = mkEl("a", "bk-rig-item");
      var fromMap = /[?&]from_map=1(&|$)/.test((window.location || {}).search || "");
      var book = "./read.html" + (fromMap ? "?from_map=1" : "");
      var destination = window.SalishPlan && window.SalishPlan.url ? window.SalishPlan.url(book) : book;
      a.href = /^[a-z0-9-]+$/.test(item.id || "") ? (destination || book) + "#" + item.id : "./map#rigs";
      a.appendChild(mkEl("span", "", item.name || item.title || item.id));
      a.appendChild(mkEl("small", "", "Open ▸"));
      host.appendChild(a);
    });
    return items;
  }

  function renderAffiliates(data) {
    var host = document.getElementById("bkTackleLinks");
    if (!host) return;
    var programs = (data && data.programs) || {};
    var approved = Object.keys(programs).filter(function (k) {
      var p = programs[k];
      return p && typeof p.link_template === "string" && p.link_template.trim() !== "" && typeof p.tag === "string" && p.tag.trim() !== "";
    });
    if (!approved.length) return; // Keep honest static empty state.
    host.replaceChildren();
    host.appendChild(mkEl("p", "bk-age", (data && data.disclosure) || "We may earn a commission when you buy through these links."));
    var list = mkEl("ul", "bk-bul");
    approved.forEach(function (k) {
      var p = programs[k];
      var target = p.target || "";
      if (!target || target.indexOf("{q}") >= 0) return;
      var href = p.link_template.replace("{url}", p.enc ? encodeURIComponent(target) : target);
      if (!/^https:\/\//i.test(href)) return;
      var li = mkEl("li"), a = mkEl("a", "", (p.network || k) + " ↗");
      a.href = href; a.target = "_blank";
      a.rel = "noopener noreferrer sponsored";
      li.appendChild(a);
      if (p.fits) li.appendChild(document.createTextNode(" — " + p.fits));
      list.appendChild(li);
    });
    if (list.children.length) host.appendChild(list);
  }

  function renderEvents(data) {
    var host = document.getElementById("bkEventsList");
    var intro = document.getElementById("bkEventsIntro");
    var countEl = document.getElementById("bkEventsCount");
    if (!host) return;
    var list = Array.isArray(data) ? data : [];
    host.replaceChildren();
    if (!list.length) {
      if (intro) intro.textContent = "Open the full Derbies directory to view dated Washington events and records.";
      return;
    }
    var confirmed = list.filter(function (d) { return d && d.status === "2027 confirmed"; });
    var unannounced = list.filter(function (d) { return d && d.status === "2027 not announced"; }).length;
    if (countEl) countEl.textContent = list.length + " tracked · " + confirmed.length + " confirmed 2027";
    if (intro) intro.textContent = confirmed.length + " confirmed 2027 events are shown below (" + unannounced + " annual events await 2027 date announcements). Confirm rules and dates directly with organizers.";
    confirmed.slice(0, 8).forEach(function (ev) {
      var card = mkEl("div", "bk-event-item");
      var top = mkEl("div", "bk-event-top");
      top.appendChild(mkEl("h4", "", ev.name || ev.id));
      top.appendChild(mkEl("span", "bk-event-badge", ev.status || "Confirmed"));
      card.appendChild(top);
      var metaParts = [ev.dates, ev.location_town, ev.target_species].filter(Boolean);
      card.appendChild(mkEl("p", "bk-event-meta", metaParts.join(" · ")));
      var href = safeUrl(ev.official_website);
      if (href) {
        var linkP = mkEl("p", "bk-verified");
        var a = mkEl("a", "", "Organizer site ↗");
        a.href = href; a.target = "_blank";
        a.rel = "noopener noreferrer";
        linkP.appendChild(a);
        if (ev.date_checked) linkP.appendChild(document.createTextNode(" · checked " + ev.date_checked));
        card.appendChild(linkP);
      }
      host.appendChild(card);
    });
  }

  function renderCharters(data) {
    var host = document.getElementById("bkChartersList");
    var countEl = document.getElementById("bkChartersCount");
    if (!host) return;
    var listings = (data && Array.isArray(data.listings)) ? data.listings : [];
    if (countEl) countEl.textContent = listings.length + " verified " + (listings.length === 1 ? "guide" : "guides");
    if (!listings.length) return; // Preserve honest empty state.
    host.replaceChildren();
    host.classList.remove("bk-empty-panel");
    listings.forEach(function (g) {
      var card = mkEl("div", "bk-event-item");
      var top = mkEl("div", "bk-event-top");
      top.appendChild(mkEl("h4", "", g.name || "Verified guide"));
      if (g.sponsored) top.appendChild(mkEl("span", "bk-event-badge", "Sponsored"));
      card.appendChild(top);
      card.appendChild(mkEl("p", "bk-event-meta", [g.area, g.verified_date ? "checked " + g.verified_date : ""].filter(Boolean).join(" · ")));
      host.appendChild(card);
    });
  }

  function loadBookData() {
    if (typeof fetch !== "function") return;
    Promise.all([
      getJSON("./data/book_topics.json"),
      getJSON("./data/rigs.json"),
      getJSON("./data/affiliates.json"),
      getJSON("./data/derbies/derbies.json"),
      getJSON("./data/guides.json")
    ]).then(function (r) {
      var topics = renderTopics(r[0]);
      var rigs = renderRigs(r[1]);
      renderAffiliates(r[2]);
      renderEvents(r[3]);
      renderCharters(r[4]);
      if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("salish:bookdata", { detail: { topics: topics, rigs: rigs } }));
      }
      // The initial hash event can precede the asynchronous topic catalogue.
      if (sectionId().indexOf("topic-") === 0) openSection(userMoved);
    });
  }

  // Checklist entries belong to a single session and Pacific calendar day.
  function initChecklist() {
    var box = document.getElementById("bkChecklist");
    if (!box) return;
    var inputs = box.querySelectorAll('input[type="checkbox"][data-check]');
    function day() {
      return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles" }).format(new Date());
    }
    var saved = { day: day() };
    try {
      var previous = JSON.parse(sessionStorage.getItem(CHECKLIST_KEY) || "null");
      if (previous && previous.day === saved.day) saved = previous;
    } catch (e) {}
    function reset() {
      saved = { day: day() };
      inputs.forEach(function (inp) { inp.checked = false; });
      try { sessionStorage.removeItem(CHECKLIST_KEY); } catch (e) {}
    }
    function freshDay() { if (saved.day !== day()) reset(); }
    window.addEventListener("pageshow", freshDay);
    window.addEventListener("beforeprint", freshDay);
    document.addEventListener("visibilitychange", freshDay);
    window.setInterval(freshDay, 60000);
    inputs.forEach(function (inp) {
      var k = inp.getAttribute("data-check");
      inp.checked = !!saved[k];
      inp.addEventListener("change", function () {
        var current = inp.checked;
        freshDay();
        inp.checked = saved[k] = current;
        try { sessionStorage.setItem(CHECKLIST_KEY, JSON.stringify(saved)); } catch (e) {}
      });
    });
    var resetBtn = document.getElementById("bkChecklistReset");
    if (resetBtn) {
      resetBtn.addEventListener("click", reset);
    }
    var printBtn = document.getElementById("bkChecklistPrint");
    if (printBtn) {
      printBtn.addEventListener("click", function () { window.print(); });
    }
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
    var view = printMedia && printMedia.matches && lastScreen || window;
    printState = { theme: root.getAttribute("data-theme"), opened: opened, x: view.scrollX, y: view.scrollY };
    restoring = printState;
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
    st.opened.forEach(function (d) { d.open = false; });
    (st.added || []).forEach(function (li) { li.remove(); });
    (st.recount || []).forEach(function (p) { p[0].nodeValue = p[1]; });
    (st.unlinked || []).forEach(function (p) { p[0].setAttribute("href", p[1]); });
    if (st.theme && st.theme !== "light") document.documentElement.setAttribute("data-theme", st.theme);
    restorePosition(st);
  }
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
      window.addEventListener("scroll", function () {
        if (!printState && !mq.matches) lastScreen = { scrollX: window.scrollX, scrollY: window.scrollY };
      }, { passive: true });
      if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
    }
    var pb = document.getElementById("bkPrintBtn");
    if (pb) pb.addEventListener("click", printBook);
  }

  var userMoved = false, restoring = null;
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach(function (t) { window.addEventListener(t, function () { userMoved = true; restoring = null; }, { passive: true }); });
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
  // Public Recon fragments predate the manual's full catalogue IDs. Resolve
  // them once for initial navigation, catalogue hydration and history changes.
  var topicAliases = new Map([
    ["tides-vs-currents", "topic-tides-vs-currents-50-min-rule"],
    ["slack-current", "topic-slack-current-why-it-matters"],
    ["salmon-id", "topic-salmon-identification"]
  ]);
  function sectionId() {
    try {
      var id = decodeURIComponent(((window.location && window.location.hash) || "").slice(1));
      return topicAliases.get(id) || id;
    } catch (e) { return ""; }
  }
  function openSection(quiet) {
    var id = sectionId();
    if (!id) id = "ch-salt";
    if (!/^(sec|ch|topic)-/.test(id)) return;
    var el = typeof document.getElementById === "function" ? document.getElementById(id) : null;
    if (!el) return;
    var tocEl = typeof document.querySelector === "function" ? document.querySelector(".bk-toc") : null;
    var tocBtn = typeof document.getElementById === "function" ? document.getElementById("bkTocBtn") : null;
    if (tocEl && tocEl.classList && tocEl.classList.contains("is-open")) {
      tocEl.classList.remove("is-open");
      if (tocBtn && tocBtn.setAttribute) tocBtn.setAttribute("aria-expanded", "false");
    }
    if (/^(sec|topic)-/.test(id)) {
      var d = el.tagName === "DETAILS" ? el : (typeof el.closest === "function" ? el.closest("details") : null);
      if (d && d.hidden) {
        d.hidden = false;
        var filters = typeof document.getElementById === "function" ? document.getElementById("bkTopicFilters") : null;
        if (filters && typeof filters.querySelectorAll === "function") {
          filters.querySelectorAll("button[data-filter]").forEach(function (x) {
            var isAll = x.getAttribute("data-filter") === "all";
            x.classList.toggle("is-active", isAll);
            x.setAttribute("aria-pressed", String(isAll));
          });
        }
        var tHost = typeof document.getElementById === "function" ? document.getElementById("bkTopicsList") : null;
        if (tHost && typeof tHost.querySelectorAll === "function") {
          tHost.querySelectorAll(".bk-topic-card").forEach(function (card) { card.hidden = false; });
        }
      }
      if (d && !d.open) d.open = true;
      if (quiet === true) { markChapter(el); return; }
      if (d && id.indexOf("topic-") === 0) {
        var summary = typeof d.querySelector === "function" ? d.querySelector("summary") : null;
        if (summary && document.activeElement !== summary && typeof summary.focus === "function") summary.focus({ preventScroll: true });
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start", behavior: "instant" });
      } else if (typeof el.scrollIntoView === "function") el.scrollIntoView();
    }
    markChapter(el);
  }
  function markChapter(el) {
    if (!el || typeof el.closest !== "function" || typeof document.querySelectorAll !== "function") return;
    var ch = el.closest(".bk-ch");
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
    function save(push, hash) {
      var ids = tables.filter(function (d) { return d.open; }).map(function (d) { return d.id; });
      var state = Object.assign({}, history.state, {
        salishBook: { tables: ids, x: window.scrollX, y: window.scrollY }
      });
      if (push && state.stMapTrail && Number.isInteger(state.stMapTrail.depth)) {
        state.stMapTrail = Object.assign({}, state.stMapTrail, { depth: state.stMapTrail.depth + 1 });
      }
      try {
        if (push) history.pushState(state, "", hash);
        else history.replaceState(state, "", hash || window.location.href);
      } catch (error) { /* Native disclosure controls still work without history. */ }
    }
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
    function restore(saved) {
      if (!saved || !Array.isArray(saved.tables)) return;
      restoring = saved;
      tables.forEach(function (d) { d.open = saved.tables.indexOf(d.id) >= 0; });
      markChapter(document.getElementById(sectionId() || "ch-salt"));
      restorePosition(saved);
    }
    window.addEventListener("popstate", function (e) {
      restoring = null;
      if (sectionId().indexOf("topic-") === 0) {
        var saved = e.state && e.state.salishBook;
        if (saved && Array.isArray(saved.tables)) tables.forEach(function (d) { d.open = saved.tables.indexOf(d.id) >= 0; });
        openSection();
        return;
      }
      restore(e.state && e.state.salishBook);
    });
    window.addEventListener("hashchange", function () {
      var id = sectionId();
      if (!history.state || !history.state.salishBook || id.indexOf("topic-") === 0) openSection();
    });
    window.addEventListener("pagehide", function () {
      if (!printState && !restoring) save(false);
    });
    var entry = history.state && history.state.salishBook;
    if (entry) restore(entry);
    window.addEventListener("scrollend", function () {
      var saved = history.state && history.state.salishBook;
      if (!printState && !restoring && saved && (saved.x !== window.scrollX || saved.y !== window.scrollY)) save(false);
    });
    return function () {
      if (userMoved) return;
      if (entry && history.state && history.state.salishBook) restore(entry);
      else openSection();
    };
  }
  function initMapReturn() {
    if (!window.location || !/[?&]from_map=1(&|$)/.test(window.location.search)) return;
    var bk = document.createElement("a");
    bk.className = "bk-back";
    if (window.SalishPlan && window.SalishPlan.bindMapReturn) window.SalishPlan.bindMapReturn(bk);
    else bk.href = "./map";
    bk.textContent = "← Back to Map";
    var compact = window.matchMedia("(max-width:1080px)");
    function placeReturn() {
      if (compact.matches) document.querySelector(".stnav").insertBefore(bk, document.getElementById("stnavBtn"));
      else document.querySelector(".bk-toc-head").appendChild(bk);
    }
    placeReturn();
    compact.addEventListener("change", placeReturn);
  }
  function initScrollSpy() {
    if (!("IntersectionObserver" in window)) return;
    var targets = document.querySelectorAll(".bk-ch[id], #sec-before-you-go");
    if (!targets.length) return;
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.id;
        document.querySelectorAll('.bk-toc-list a[href^="#"]').forEach(function (a) {
          if (a.getAttribute("href") === "#" + id) a.setAttribute("aria-current", "true");
          else a.removeAttribute("aria-current");
        });
      });
    }, { rootMargin: "-15% 0px -70% 0px" });
    targets.forEach(function (el) { observer.observe(el); });
  }
  function init() {
    initMapReturn();
    openSection();
    var settle = initSectionHistory() || function () { if (!userMoved) openSection(); };
    if (document.fonts) document.fonts.ready.then(settle);
    loadManifest().then(function () { setTimeout(settle, 50); });
    if (document.readyState === "complete") setTimeout(settle, 50); else window.addEventListener("load", function () { setTimeout(settle, 50); });
    syncPlates();
    loadBookData();
    initChecklist();
    initScrollSpy();
    initPrint();
    window.addEventListener("salish:theme", syncPlates);
    new MutationObserver(syncPlates).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    var toc = document.querySelector(".bk-toc"), btn = document.getElementById("bkTocBtn"), links = document.querySelectorAll('.bk-toc-list a[href^="#"]');
    function closeChapters(restore) {
      if (!toc || !btn) return;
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
        closeChapters(false);
      });
    });
    var dlg = document.getElementById("bkZoom"), img = document.getElementById("bkZoomImg"), cap = document.getElementById("bkZoomCap"), x = document.getElementById("bkZoomX");
    if (dlg && img && x) {
      var opener = null;
      document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest(".bk-plate-btn");
        if (!b || dlg.open) return;
        var fig = b.closest("figure"), src = b.querySelector("img");
        if (!fig || fig.classList.contains("is-pending") || !src) return;
        if (!dlg.showModal) return;
        img.src = src.currentSrc || src.src; img.alt = src.alt;
        if (cap) cap.textContent = fig.getAttribute("data-title") || "";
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
