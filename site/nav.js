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

  // ---- the right-hand cluster (master design §4.1): Search, then the Light | Dark pill. theme.js sets the pre-paint theme ----
  var tools = nav.querySelector(".stnav-tools");
  if (!tools) { tools = document.createElement("div"); tools.className = "stnav-tools"; nav.appendChild(tools); }
  var searchBtn = document.getElementById("searchBtn");
  function openSearch() { if (searchBtn) searchBtn.click(); else location.href = "./map#search"; } // Ctrl+K: the map opens its search, any other page goes to the map with it open
  if (!searchBtn) { // a page without the map: Search is a plain link to the map with its search open
    var sLink = document.createElement("a"); sLink.className = "stnav-search"; sLink.href = "./map#search";
    sLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Search</span>';
    tools.insertBefore(sLink, tools.firstChild);
  }
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  });
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z"/></svg>';
  var pill = document.createElement("div"); pill.className = "stnav-theme"; pill.setAttribute("role", "group"); pill.setAttribute("aria-label", "Colour theme");
  pill.innerHTML = '<button type="button" data-theme="light" aria-label="Light theme" aria-pressed="false">' + SUN + "<span>Light</span></button>" +
    '<button type="button" data-theme="dark" aria-label="Dark theme" aria-pressed="false"><span>Dark</span>' + MOON + "</button>";
  function setTheme(next) {
    if (window.SalishTheme && typeof window.SalishTheme.set === "function") return window.SalishTheme.set(next);
    document.documentElement.dataset.theme = next;
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", next === "light" ? "#1C343A" : "#0B0E13");
    try { localStorage.setItem("st_theme", next); } catch (e) {}
    syncTheme(next);
    try { window.dispatchEvent(new CustomEvent("salish:theme", { detail: { theme: next } })); } catch (e) {}
  }
  function syncTheme(mode) {
    for (var i = 0; i < pill.children.length; i++) pill.children[i].setAttribute("aria-pressed", String(pill.children[i].getAttribute("data-theme") === mode));
  }
  pill.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-theme]");
    if (b && b.getAttribute("aria-pressed") !== "true") setTheme(b.getAttribute("data-theme"));
  });
  tools.appendChild(pill);
  syncTheme(document.documentElement.dataset.theme || "dark");
  window.addEventListener("salish:theme", function (e) { if (e && e.detail && e.detail.theme) syncTheme(e.detail.theme); });

  // ---- map page only: My water opens the left "What's hot" drawer, and #fish / #water / #search links from other pages open that panel ----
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
    // #fish / #water / #search links from other pages: the map opens its default Layers panel at `load` and its 60% map rule would fold a drawer
    // opened before that, so wait for startup to settle, then give the add-ons up to 8 s. Back and Forward (hashchange) run at once.
    function deepLink() {
      var h = location.hash;
      if (h !== "#fish" && h !== "#water" && h !== "#search") return;
      var target = h === "#water" ? water : h === "#search" ? document.getElementById("searchBtn") : fish, tries = 0;
      (function go() { if (window.SalishSheet && window.SalishSpecies && target && (h !== "#search" || window.SalishSearch)) target.click(); else if (++tries < 80) setTimeout(go, 100); })();
    }
    if (document.readyState === "complete") deepLink(); else window.addEventListener("load", function () { setTimeout(deepLink, 400); });
    window.addEventListener("hashchange", deepLink);
  }
})();
