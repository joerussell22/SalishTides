// Reading state contains only chapter ids, positions and type size.
(function () {
  "use strict";
  const byId = id => document.getElementById(id);
  const book = byId("reader"), drawer = byId("drawer"), zoom = byId("zoom");
  const chart = byId("returnChart"), plan = window.SalishPlan;
  const fromMap = new URLSearchParams(location.search).getAll("from_map");
  const returning = fromMap.length === 1 && fromMap[0] === "1";
  const trips = window.SalishTripPair;
  const trip = returning && trips ? trips.current(location.search) : null;
  if (plan && plan.url) {
    const manual = plan.url("./book.html" + (returning ? "?from_map=1" : ""));
    if (manual) document.querySelectorAll("a.reference").forEach(link => link.setAttribute("href", manual));
  }
  if (returning) {
    chart.hidden = false;
    if (plan && plan.bindMapReturn) plan.bindMapReturn(chart, trip ? trip.kind + ":" + trip.id : "");
    else if (trip) chart.setAttribute("href", trips.chartUrl(trip));
  }
  if (book && trip) {
    const details = document.createElement("aside");
    details.className = "reader-trip";
    details.setAttribute("aria-label", "Saved trip");
    const name = document.createElement("strong"), when = document.createElement("span");
    name.textContent = trip.name;
    when.textContent = trips.when(trip);
    details.append(name, when);
    const notice = trips.forecastNotice(trip);
    if (notice) {
      const hint = document.createElement("span");
      hint.className = "trip-caution";
      hint.textContent = notice;
      details.append(hint);
    }
    book.querySelector(".reader-bar").after(details);
  }
  if (!book || !drawer || !drawer.showModal) return;

  const pages = Array.from(book.querySelectorAll("article"));
  const ids = new Map(pages.map((node, i) => [node.id, i]));
  const titles = pages.map(node => node.querySelector("h1").textContent);
  const contents = byId("contents"), query = byId("query");
  const entries = Array.from(contents.querySelectorAll(".part a"));
  const aliases = new Map([
    ["ch-tackle", "casting-jig-beach"], ["tides-vs-currents", "ch-salt"], ["slack-current", "ch-salt"],
    ["salmon-id", "ch-species"], ["ch-gear", "casting-jig-beach"], ["ch-fresh", "slip-bobber-river"]
  ]);
  for (const page of pages) {
    const anchor = page.querySelector(".alias");
    if (anchor) aliases.set(anchor.id, page.id);
  }
  // The boat planner names trolling rigs. Keep the same shareable rig
  // section link but open the lesson that matches that choice.
  if (plan && plan.get && plan.get().mode === "boat" && ids.has("downrigger-trolling")) {
    aliases.set("ch-rigs", "downrigger-trolling");
  }
  const previous = byId("prev"), next = byId("next"), save = byId("save"), resume = byId("resume");
  const smaller = byId("smaller"), larger = byId("larger");
  const sizeKey = "st_reader_scale", markKey = "st_reader_marks", placeKey = "st_reader_place";
  const scale = [0.88, 1, 1.12, 1.25, 1.4, 1.56];
  let active = -1, announceTimer, scrollTimer, requested = null;

  function get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch (_) { return fallback; }
  }
  function put(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (_) { return false; }
  }
  function say(text) {
    clearTimeout(announceTimer);
    byId("notice").textContent = text;
    announceTimer = setTimeout(() => { byId("notice").textContent = ""; }, 2600);
  }
  function isPlace(value) {
    return value && ids.has(value.id) && Number.isFinite(value.y) && value.y >= 0 && value.y <= 1;
  }
  const savedMarks = get(markKey, []);
  const marks = new Map((Array.isArray(savedMarks) ? savedMarks : [])
    .filter(isPlace).map(item => [item.id, item]));
  const last = get(placeKey, null);
  function position() {
    const page = pages[active], rect = page.getBoundingClientRect();
    const top = book.querySelector(".reader-bar").getBoundingClientRect().bottom;
    return { id: page.id, y: Math.min(1, Math.max(0, (top - rect.top) / Math.max(1, rect.height))) };
  }
  function move(to) {
    const rect = pages[active].getBoundingClientRect();
    const top = book.querySelector(".reader-bar").getBoundingClientRect().bottom;
    window.scrollTo(0, to ? window.scrollY + rect.top + rect.height * to.y - top : 0);
  }
  let fontSize = get(sizeKey, 1);
  if (!Number.isInteger(fontSize) || !scale[fontSize]) fontSize = 1;
  function size(change) {
    const place = active !== -1 ? position() : null;
    fontSize = Math.max(0, Math.min(scale.length - 1, fontSize + change));
    book.style.setProperty("--scale", scale[fontSize]);
    smaller.disabled = fontSize === 0;
    larger.disabled = fontSize === scale.length - 1;
    if (change) {
      const savedSize = put(sizeKey, fontSize);
      if (place && place.y > 0) move(place);
      say("Text size " + Math.round(scale[fontSize] * 100) + "%" + (savedSize ? "" : " for this tab only"));
    }
  }
  smaller.addEventListener("click", () => size(-1));
  larger.addEventListener("click", () => size(1));
  size(0);

  function refreshMarks() {
    const marked = marks.has(pages[active].id);
    save.setAttribute("aria-pressed", String(marked));
    save.title = marked ? "Remove bookmark" : "Bookmark chapter";
    save.setAttribute("aria-label", save.title);
    const group = contents.querySelector(".bookmarks");
    const list = group.querySelector("div");
    list.replaceChildren();
    for (const item of Array.from(marks.values()).reverse()) {
      const link = document.createElement("a");
      link.href = "#" + item.id;
      link.textContent = titles[ids.get(item.id)];
      list.append(link);
    }
    group.hidden = marks.size === 0;
  }
  save.addEventListener("click", () => {
    const here = position();
    const adding = !marks.has(here.id);
    if (adding) marks.set(here.id, here);
    else marks.delete(here.id);
    const stored = put(markKey, Array.from(marks.values()));
    refreshMarks();
    say((adding ? "Bookmark added" : "Bookmark removed") + (stored ? "" : " for this tab only"));
  });

  function pageLinks(control, bottom, index) {
    const available = !!pages[index];
    bottom.hidden = !available;
    if (available) {
      control.href = bottom.href = "#" + pages[index].id;
      control.removeAttribute("aria-disabled");
      control.title = bottom.querySelector("span").textContent = titles[index];
    } else {
      control.removeAttribute("href");
      control.setAttribute("aria-disabled", "true");
      control.title = "";
    }
  }
  function show(first) {
    clearTimeout(scrollTimer);
    const hash = location.hash.slice(1), id = aliases.get(hash) || hash;
    active = ids.get(id) ?? 0;
    pages.forEach((page, i) => { page.hidden = i !== active; });
    entries.forEach((link, i) => {
      if (i === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    const heading = pages[active].querySelector("h1");
    document.title = titles[active] + " · Salish Tides Field Book";
    byId("counter").textContent = (active + 1) + " / " + pages.length;
    book.style.setProperty("--progress", ((active + 1) / pages.length * 100) + "%");
    pageLinks(previous, byId("before"), active - 1);
    pageLinks(next, byId("after"), active + 1);
    refreshMarks();
    if (!first) resume.hidden = true;
    if (first && !hash && isPlace(last) && (last.id !== pages[0].id || last.y > .04)) {
      resume.href = "#" + last.id;
      resume.textContent = "Continue reading “" + titles[ids.get(last.id)] + "” →";
      resume.hidden = false;
    }
    if (!first) heading.focus({ preventScroll: true });
    const restore = requested && requested.id === pages[active].id ? requested : null;
    requested = null;
    move(restore);
    if (resume.hidden) put(placeKey, position());
  }

  // Keep ordinary anchors and history entries, including the Chart return state.
  function go(id, place) {
    if (!ids.has(id)) return;
    requested = place || null;
    if (location.hash === "#" + id) show(false);
    else location.hash = id;
  }
  window.addEventListener("hashchange", () => show(false));
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!resume.hidden && window.scrollY < 80) return;
      put(placeKey, position());
    }, 180);
  }, { passive: true });
  window.addEventListener("pagehide", () => {
    if (resume.hidden || window.scrollY >= 80) put(placeKey, position());
  });
  resume.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(last.id, last);
  });

  function clean(str) {
    return str.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }
  const index = pages.map((page, i) => ({
    title: clean(titles[i]),
    part: clean(page.dataset.part),
    body: clean([titles[i], page.dataset.part, page.textContent].join(" "))
  }));
  const results = document.createElement("div");
  results.className = "results";
  contents.querySelector(".index-top").after(results);
  function search() {
    const terms = clean(query.value).split(" ").filter(Boolean);
    results.replaceChildren();
    const matches = [];
    if (terms.length) {
      index.forEach((item, i) => {
        if (terms.every(term => item.body.includes(term))) {
          const rank = terms.reduce((n, term) => n + (item.title.includes(term) ? 5 : item.part.includes(term) ? 1 : 0), 0);
          matches.push({ i, rank });
        }
      });
      matches.sort((a, b) => b.rank - a.rank || a.i - b.i);
      for (const match of matches) results.append(entries[match.i].cloneNode(true));
    }
    const count = matches.length;
    for (const part of contents.querySelectorAll(".part")) part.hidden = terms.length > 0;
    contents.querySelector(".bookmarks").hidden = terms.length > 0 || !marks.size;
    byId("count").textContent = !terms.length ? "" : count ? count + (count === 1 ? " chapter" : " chapters")
      : "No matches. Try a fish, a place or a knot.";
    drawer.scrollTop = 0;
  }
  drawer.append(contents);
  function openIndex(find) {
    query.value = "";
    search();
    if (!drawer.open) drawer.showModal();
    if (find) query.focus();
    else {
      drawer.querySelector(".dismiss").focus({ preventScroll: true });
      if (active > 5 && !marks.size) entries[active].scrollIntoView({ block: "center" });
    }
  }
  byId("searchBtn").addEventListener("click", event => {
    event.preventDefault();
    openIndex(event.detail === 0);
  });
  byId("find").addEventListener("click", () => openIndex(true));
  query.addEventListener("input", search);
  query.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    const first = results.querySelector("a") || (!query.value.trim() && entries[0]);
    if (first) first.click();
  });
  // A search input otherwise consumes the first Escape to clear its value.
  drawer.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    drawer.close();
  });
  drawer.addEventListener("click", event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const id = link.hash.slice(1);
    drawer.close();
    go(id, link.closest(".bookmarks") && marks.get(id));
  });
  [drawer, zoom].forEach(dialog => {
    dialog.querySelector(".dismiss").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
  });
  for (const img of book.querySelectorAll("article figure img")) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "enlarge";
    button.setAttribute("aria-label", "Enlarge illustration · " + img.alt);
    button.setAttribute("aria-haspopup", "dialog");
    img.replaceWith(button);
    button.append(img);
    button.addEventListener("click", () => {
      const enlarged = zoom.querySelector("img");
      enlarged.src = img.src;
      enlarged.alt = img.alt;
      const caption = button.parentNode.querySelector("figcaption");
      zoom.querySelector("figcaption").textContent = caption ? caption.textContent : img.alt;
      zoom.showModal();
    });
  }
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || drawer.open || zoom.open || event.altKey || event.ctrlKey || event.metaKey ||
        event.shiftKey || document.querySelector(".zmore:not([hidden]), .stnav[data-open]") ||
        event.target.closest("input, textarea, select, [contenteditable]")) return;
    if (event.key === "/") { event.preventDefault(); openIndex(true); }
    else if (event.key === "ArrowRight" && pages[active + 1]) next.click();
    else if (event.key === "ArrowLeft" && active > 0) previous.click();
  });
  book.classList.add("ready");
  show(true);
})();
