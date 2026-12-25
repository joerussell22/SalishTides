/* Pre-paint theme bootstrap (CSP-safe external script; Master Design §1: saved st_theme/st-theme wins, else prefers-color-scheme). */
(function () {
  var t = "dark";
  try {
    var v = localStorage.getItem("st_theme") || localStorage.getItem("st-theme");
    if (v === "light" || v === "dark") t = v;
    else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) t = "light";
  } catch (e) {}
  document.documentElement.dataset.theme = t;
  function setMeta() { var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", t === "light" ? "#1C343A" : "#0B0E13"); }
  setMeta();
  document.addEventListener("DOMContentLoaded", setMeta);
})();
