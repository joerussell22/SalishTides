// Global top bar (DESIGN.md §25.2): the Menu button on narrow screens, and on the map the Field book / My water links.
(function () {
  var nav = document.querySelector(".stnav"), menuBtn = document.getElementById("stnavBtn");
  if (!nav || !menuBtn) return;
  function isOpen() { return nav.hasAttribute("data-open"); }
  function setOpen(open) { nav.toggleAttribute("data-open", !!open); menuBtn.setAttribute("aria-expanded", String(!!open)); }
  menuBtn.addEventListener("click", function () { setOpen(!isOpen()); });
  // Picking a page link, tapping or moving focus outside the bar, or Esc (focus goes back to the Menu button) all close the menu.
  nav.addEventListener("click", function (e) { if (e.target.closest(".stnav-list") && isOpen()) setOpen(false); });
  nav.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) { e.stopPropagation(); setOpen(false); menuBtn.focus(); } });
  document.addEventListener("pointerdown", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });
  document.addEventListener("focusin", function (e) { if (isOpen() && !nav.contains(e.target)) setOpen(false); });

  // ---- two-theme switcher (data-theme="dark|light", prefers-color-scheme default, localStorage st_theme) ----
  var TKEY = "st_theme", LEGACY_TKEY = "st-theme";
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z"/></svg>';
  function readTheme() {
    try {
      var v = localStorage.getItem(TKEY) || localStorage.getItem(LEGACY_TKEY);
      if (v === "light" || v === "dark") return v;
    } catch (e) {}
    try { if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) return "light"; } catch (e) {}
    return "dark";
  }
  function applyTheme(mode, persist) {
    var m = mode === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = m;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", m === "light" ? "#1C343A" : "#0B0E13");
    if (persist) { try { localStorage.setItem(TKEY, m); } catch (e) {} }
    syncThemeToggle(m);
    return m;
  }
  var tBtn = document.createElement("button");
  tBtn.id = "stThemeBtn";
  tBtn.type = "button";
  tBtn.className = "stnav-theme";
  function syncThemeToggle(mode) {
    var light = mode === "light";
    tBtn.innerHTML = (light ? MOON : SUN) + "<span>" + (light ? "Dark" : "Light") + "</span>";
    tBtn.setAttribute("aria-pressed", String(light));
    tBtn.setAttribute("aria-label", light ? "Switch to dark theme" : "Switch to light theme");
    tBtn.setAttribute("title", light ? "Switch to dark theme" : "Switch to light theme");
  }
  tBtn.addEventListener("click", function () {
    var next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    if (window.SalishTheme && typeof window.SalishTheme.set === "function") window.SalishTheme.set(next);
    else { applyTheme(next, true); try { window.dispatchEvent(new CustomEvent("salish:theme", { detail: { theme: next } })); } catch (e) {} }
  });
  var tools = nav.querySelector(".stnav-tools");
  if (tools) tools.appendChild(tBtn);
  else nav.appendChild(tBtn);
  applyTheme(document.documentElement.dataset.theme || readTheme(), false);
  window.addEventListener("salish:theme", function (e) { if (e && e.detail && e.detail.theme) syncThemeToggle(e.detail.theme); });

  // ---- map page only: My water opens the left "What's hot" drawer, and #fish / #water links from other pages open that panel ----
  var sheet = document.getElementById("sheet"), water = document.getElementById("navWater"), fish = document.getElementById("fishBtn");
  if (sheet && water) {
    water.addEventListener("click", function () { // phone: the What's hot sheet; desktop: the left drawer
      if (window.innerWidth < 900) { if (window.SalishSheet) window.SalishSheet.open("half"); }
      else if (document.getElementById("hotToggle")) document.getElementById("hotToggle").click();
    });
    var sync = function () { // the button reads as expanded while the drawer (desktop) or the sheet (phone) is showing
      water.setAttribute("aria-expanded", String(window.innerWidth < 900 ? sheet.classList.contains("half") || sheet.classList.contains("open") : sheet.classList.contains("desk-open")));
    };
    new MutationObserver(sync).observe(sheet, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", sync);
    sync();
    // On a phone the Field book button sits inside the closed menu, so when the Fish guide shuts (it removes itself 260 ms later),
    // focus that fell to the page goes to the Menu button; on desktop the guide's own focus return reaches the button.
    new MutationObserver(function () {
      if (fish.getAttribute("aria-expanded") === "false") setTimeout(function () { if (document.activeElement === document.body) menuBtn.focus(); }, 300);
    }).observe(fish, { attributes: true, attributeFilter: ["aria-expanded"] });
    // #fish / #water links from other pages: the map opens its default Layers panel at `load` and its 60% map rule would fold a drawer
    // opened before that, so wait for startup to settle, then give the add-ons up to 8 s. Back and Forward (hashchange) run at once.
    function deepLink() {
      var h = location.hash;
      if (h !== "#fish" && h !== "#water") return;
      var target = h === "#water" ? water : fish, tries = 0;
      (function go() { if (window.SalishSheet && window.SalishSpecies) target.click(); else if (++tries < 80) setTimeout(go, 100); })();
    }
    if (document.readyState === "complete") deepLink(); else window.addEventListener("load", function () { setTimeout(deepLink, 400); });
    window.addEventListener("hashchange", deepLink);
  }
})();
