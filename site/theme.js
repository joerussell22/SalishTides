/* Pre-paint theme bootstrap (CSP-safe external script: a saved st_theme/st-theme wins, else Light/Paper for everyone. The OS preference is not followed.) */
(function () {
  var t = "light";
  try {
    var v = localStorage.getItem("st_theme");
    if (v !== "light" && v !== "dark") v = localStorage.getItem("st-theme");
    if (v === "light" || v === "dark") t = v;
  } catch (e) {}
  document.documentElement.dataset.theme = t;
  function setMeta() {
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "light" ? "#12362F" : "#0A1A17");
  }
  setMeta();
  document.addEventListener("DOMContentLoaded", setMeta);
})();
