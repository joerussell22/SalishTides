// Chapter links share the trip planner's allowlist. Keep the selected map
// card, camera and forecast time in this history entry, never in a lesson URL.
(function () {
  "use strict";

  var CHAPTER_TITLES = {
    salt: "Puget Sound salt",
    coast: "Coast & Strait",
    rivers: "Reading river seams",
    lakes: "A lake in layers"
  };

  function effectiveChapter(link) {
    var base = link.getAttribute("data-rb-base-chapter") || link.getAttribute("data-rb-chapter");
    return /^(salt|coast|rivers|lakes)$/.test(base) ? base : "";
  }

  function destination(link) {
    var chapter = effectiveChapter(link);
    if (!chapter) return "";
    if (chapter !== link.getAttribute("data-rb-chapter")) {
      link.setAttribute("data-rb-chapter", chapter);
      var titleEl = typeof link.querySelector === "function" ? link.querySelector("strong") : null;
      if (titleEl && CHAPTER_TITLES[chapter]) titleEl.textContent = CHAPTER_TITLES[chapter];
    }
    var dest = "./read.html?from_map=1#ch-" + chapter;
    return window.SalishPlan && window.SalishPlan.url ? window.SalishPlan.url(dest) : dest;
  }
  function sync() {
    document.querySelectorAll(".rb-card a[data-rb-chapter]").forEach(function (link) {
      var href = destination(link);
      if (href && href !== link.getAttribute("href")) link.setAttribute("href", href);
    });
  }
  window.addEventListener("salish:activity", sync);
  window.addEventListener("salish:plan", sync);
  window.addEventListener("salish:card", sync);
  window.addEventListener("pageshow", sync);

  // app.js records the active public card and camera on click and pagehide.
  // Save only an explicit scrubber selection, with the original base time so
  // returning from a long read doesn't advance the chosen forecast.
  function rememberTime() {
    try {
      var state = history.state, scrubber = window.SalishTimeScrubber;
      if (!state || !state.stMapCamera || !state.stMapCard || !scrubber) return;
      var picked = scrubber.getState();
      if (picked.isNow || picked.targetMs !== window.SalishTime.now()) return;
      var view = Object.assign({}, state.stMapCamera, {
        readingTime: { baseMs: picked.baseMs, offsetHours: picked.offsetHours, step: picked.step }
      });
      history.replaceState(Object.assign({}, state, { stMapCamera: view }), "");
    } catch (err) { /* The link works with history disabled. */ }
  }

  function restoreTime() {
    try {
      var state = history.state, scrubber = window.SalishTimeScrubber;
      var view = state && state.stMapCard && state.stMapCamera;
      var when = view && view.readingTime;
      if (!when || !scrubber || !window.SalishTime.live() || view.path !== location.pathname + location.search) return;
      if (!Number.isFinite(when.baseMs) || !Number.isFinite(when.offsetHours) ||
          when.offsetHours <= 0 || when.offsetHours > 36 || ![.5, 1].includes(when.step)) return;
      if (when.baseMs + when.offsetHours * 3600000 <= Date.now()) return;
      scrubber.setOffset(when.offsetHours, { baseMs: when.baseMs, step: when.step });
    } catch (err) { /* Leave the clock live if the saved selection is missing. */ }
  }
  restoreTime();
  window.addEventListener("pagehide", rememberTime);
  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("a[href]");
    if (!link || link.target || link.hasAttribute("download")) return;
    sync();
    try {
      var to = new URL(link.href), here = new URL("./", location.href);
      if (to.origin !== here.origin || (to.pathname !== here.pathname + "read.html" &&
          to.pathname !== here.pathname + "book.html")) return;
      rememberTime();
    } catch (err) { /* A malformed destination carries no state. */ }
  }, true);
})();
