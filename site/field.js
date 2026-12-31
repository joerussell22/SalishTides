// Live Field Book search across chapters, reference tables, Tackle & Gear, Events, Charters, rigs, and all 25 topics.
// The full text, hash links, and print edition remain usable without JavaScript.
(function () {
  "use strict";
  const byId = id => document.getElementById(id);
  const form = byId("fbFind"), term = byId("fbTerm"), list = document.querySelector(".fb-list");
  const results = byId("fbResults"), matches = byId("fbMatches"), resume = byId("fbResume");
  if (!form || !term || !list || !results || !matches) return;

  const chapters = Array.from(document.querySelectorAll(".bk-ch"));
  const key = "salish.field.chapter.v1";
  const plain = el => (el ? el.textContent.trim().replace(/\s+/g, " ") : "");
  function fold(s) { return String(s || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

  const entries = chapters.map((ch, i) => {
    const title = plain(ch.querySelector("h2"));
    const ref = ch.querySelector(".bk-ref");
    const listSmall = list.children[i] && list.children[i].querySelector("small");
    const summary = plain(listSmall) || plain(ch.querySelector(".bk-lead"));
    const text = Array.from(ch.querySelectorAll(".fb-copy,.bk-lead,.bk-infobox,.bk-callout,.bk-specs,.bk-kicker,.bk-src,.bk-subentry"))
      .map(plain).join(" ");
    return {
      title,
      summary,
      id: ch.id,
      ref,
      body: fold(title + " " + summary + " " + text),
      table: fold(plain(ref))
    };
  });

  // Extra searchable entries loaded asynchronously from book_topics.json & rigs.json.
  let topicEntries = [];
  let rigEntries = [];

  function setTopics(topics) {
    topicEntries = (Array.isArray(topics) ? topics : []).map(t => {
      const text = [
        t.title,
        t.chapter_label,
        t.lead,
        (t.keywords || []).join(" "),
        t.on_water_note,
        ...(t.sections || []).map(s => (s.heading || "") + " " + (s.body || ""))
      ].join(" ");
      return {
        kind: "Topic",
        title: t.title,
        summary: (t.chapter_label || "Topic") + " · " + (t.lead || ""),
        href: "#topic-" + t.id,
        hay: fold(text)
      };
    });
    if (term.value.trim()) showMatches();
  }

  function setRigs(rigs) {
    rigEntries = (Array.isArray(rigs) ? rigs : []).map(r => {
      const name = r.name || r.title || r.id;
      const summary = r.summary || r.best_for || "Sourced rig / knot diagram";
      return {
        kind: "Rig / Knot",
        title: name,
        summary,
        href: "#bkRigsIndexWrap",
        hay: fold([name, summary, r.category, r.target_species, (r.tags || []).join(" ")].join(" "))
      };
    });
    if (term.value.trim()) showMatches();
  }

  window.addEventListener("salish:bookdata", e => {
    const d = e && e.detail;
    if (!d) return;
    if (d.topics) setTopics(d.topics);
    if (d.rigs) setRigs(d.rigs);
  });

  function showMatches() {
    const q = fold(term.value).replace(/\bplainer\b/g, "planer");
    const words = q ? q.split(" ") : [];
    matches.replaceChildren();
    results.hidden = !q;
    list.hidden = !!q;
    if (!q) return;

    for (const entry of entries) {
      if (!words.every(w => (entry.body + " " + entry.table).includes(w))) continue;
      const inTable = !!entry.ref && words.every(w => entry.table.includes(w)) && !fold(entry.title).includes(q);
      const link = document.createElement("a"), detail = document.createElement("small");
      link.href = "#" + (inTable ? entry.ref.id : entry.id);
      link.textContent = entry.title;
      detail.textContent = (inTable ? "Reference table · " : "Chapter · ") + entry.summary;
      link.appendChild(detail);
      matches.appendChild(link);
    }

    for (const t of topicEntries) {
      if (!words.every(w => t.hay.includes(w))) continue;
      const link = document.createElement("a"), detail = document.createElement("small");
      link.href = t.href;
      link.textContent = t.title;
      detail.textContent = "Topic · " + t.summary;
      link.addEventListener("click", () => {
        const card = byId(t.href.slice(1));
        if (card && card.tagName === "DETAILS") {
          card.hidden = false;
          card.open = true;
        }
      });
      link.appendChild(detail);
      matches.appendChild(link);
    }

    for (const r of rigEntries) {
      if (!words.every(w => r.hay.includes(w))) continue;
      const link = document.createElement("a"), detail = document.createElement("small");
      link.href = r.href;
      link.textContent = r.title;
      detail.textContent = "Rig / Knot · " + r.summary;
      link.appendChild(detail);
      matches.appendChild(link);
    }

    const n = matches.children.length;
    const status = byId("fbStatus");
    if (status) {
      status.textContent = n ? n + (n === 1 ? " result" : " results") : "No entry found. Try salmon, oyster, slack, Palomar, or kokanee.";
    }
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
    if (!resume) return;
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
})();
