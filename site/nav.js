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
