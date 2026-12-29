/* Pre-paint theme bootstrap (CSP-safe external script; master design §1 as ruled in AO-028.8 §1: a saved st_theme/st-theme wins, else Light for everyone. The OS preference is not followed.) */
(function () {
  var t = "light";
  try {
    var v = localStorage.getItem("st_theme");
    if (v !== "light" && v !== "dark") v = localStorage.getItem("st-theme");
    if (v === "light" || v === "dark") t = v;
  } catch (e) {}
  document.documentElement.dataset.theme = t;
  function setMeta() { var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", t === "light" ? "#1C343A" : "#0B0E13"); }
  setMeta();
  document.addEventListener("DOMContentLoaded", setMeta);
})();
