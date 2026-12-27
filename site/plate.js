// Native Dark / Light plates (Master Design 6) for any <figure data-plate="P11">. The plate manifest decides: until a plate is in it,
// the slot asks for nothing and shows its "coming soon" line. The edition follows the theme.
(function () {
  "use strict";
  var figs = document.querySelectorAll("figure[data-plate]"), plates = null;
  function paint() {
    var theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    figs.forEach(function (fig) {
      var p = plates && plates[fig.getAttribute("data-plate")], ed = p && p.editions && p.editions[theme], img = fig.querySelector("img");
      if (!ed || !ed["1280"]) return;
      ["avif", "webp"].forEach(function (type) {
        var s = fig.querySelector('source[type="image/' + type + '"]');
        s.sizes = "(max-width: 1360px) 100vw, 1296px";
        s.srcset = Object.keys(ed).map(function (k) { return "./" + ed[k][type] + " " + ed[k].w + "w"; }).join(", ");
      });
      img.alt = p.alt || "";
      img.onload = function () { fig.classList.remove("is-pending"); };
      img.onerror = function () { fig.classList.add("is-pending"); };
      img.src = "./" + ed["1280"].webp;
    });
  }
  if (!figs.length) return;
  fetch("./assets/plates/manifest.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
    plates = m && m.plates;
    paint();
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }).catch(function () { /* offline: the slot keeps its line */ });
})();
