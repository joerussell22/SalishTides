// The printed book, hash links and full text stay usable without this enhancement.
(function () {
  "use strict";
  const byId = id => document.getElementById(id);
  const form = byId("fbFind"), term = byId("fbTerm"), list = document.querySelector(".fb-list");
  const results = byId("fbResults"), matches = byId("fbMatches"), resume = byId("fbResume");
  const chapters = Array.from(document.querySelectorAll(".bk-ch"));
  const key = "salish.field.chapter.v1";
  const plain = el => el.textContent.trim().replace(/\s+/g, " ");
  function fold(s) { return s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  const entries = chapters.map((ch, i) => {
    const title = plain(ch.querySelector("h2")), ref = ch.querySelector(".bk-ref");
    const summary = plain(list.children[i].querySelector("small"));
    const text = Array.from(ch.querySelectorAll(".fb-copy,.bk-specs,.fb-study figcaption,.bk-kicker,.bk-src")).map(plain).join(" ");
    return { title, summary, id: ch.id, ref, body: fold(title+" "+summary+" "+text), table: fold(plain(ref)) };
  });
  function showMatches() {
    const q = fold(term.value), words = q.split(" ");
    matches.replaceChildren();
    results.hidden = !q;
    list.hidden = !!q;
    if (!q) return;
    for (const entry of entries) {
      if (!words.every(w => (entry.body+" "+entry.table).includes(w))) continue;
      const inTable = words.every(w => entry.table.includes(w)) && !fold(entry.title).includes(q);
      const link = document.createElement("a"), detail = document.createElement("small");
      link.href = "#" + (inTable ? entry.ref.id : entry.id);
      link.textContent = entry.title;
      detail.textContent = (inTable ? "Reference table · " : "") + entry.summary;
      link.appendChild(detail);
      matches.appendChild(link);
    }
    const n = matches.children.length;
    byId("fbStatus").textContent = n ? n + (n === 1 ? " chapter" : " chapters") : "No entry found. Try salmon, oyster, drift or Palomar.";
  }
  form.hidden = false;
  term.addEventListener("input", showMatches);
  form.addEventListener("submit", e => {
    e.preventDefault();
    showMatches();
    if (matches.firstElementChild) matches.firstElementChild.click();
    else term.focus();
  });
  term.addEventListener("keydown", e => {
    if (e.key === "Escape") { term.value = ""; showMatches(); }
  });
  function bookmark(id) {
    const chapter = entries.find(c => c.id === id);
    if (!chapter) return;
    resume.textContent = "Resume · " + chapter.title;
    resume.href = "#" + id;
    resume.hidden = false;
    try { localStorage.setItem(key, id); } catch (_) {}
  }
  try { bookmark(localStorage.getItem(key)); } catch (_) {}
  function visit() {
    const target = byId(location.hash.slice(1));
    const ch = target && target.closest(".bk-ch");
    if (ch) bookmark(ch.id);
    // Back to a saved results list keeps the reader's search. A new Contents
    // link still starts with the full chapter list.
    if (target === byId("contents") && !window.history?.state?.salishBook) {
      term.value = "";
      showMatches();
    }
  }
  visit();
  window.addEventListener("hashchange", visit);
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(records => {
      for (const record of records) if (record.isIntersecting) bookmark(record.target.id);
    }, { rootMargin: "-15% 0px -75% 0px" });
    for (const ch of chapters) observer.observe(ch);
  }
  const zoom = byId("bkZoom");
  document.querySelectorAll(".fb-enlarge").forEach(button => {
    button.addEventListener("click", () => {
      const image = button.querySelector("img");
      if (!zoom.showModal) { location.href = image.src; return; }
      byId("bkZoomImg").src = image.src;
      byId("bkZoomImg").alt = image.alt;
      byId("bkZoomCap").textContent = plain(button.parentElement.querySelector("figcaption"));
      zoom.showModal();
    });
  });
})();
