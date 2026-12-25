// Frame-buster: GitHub Pages cannot send X-Frame-Options or CSP frame-ancestors.
(function () {
  "use strict";
  if (window.top === window.self) return;
  try {
    window.top.location.replace(window.location.href);
  } catch (e) {
    try {
      window.top.location = window.location.href;
    } catch (e2) {
      try {
        document.documentElement.style.display = "none";
      } catch (e3) {}
    }
  }
})();
