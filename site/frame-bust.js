// Frame-buster: GitHub Pages cannot send X-Frame-Options or CSP frame-ancestors.
(function () {
  "use strict";
  try {
    if (window.top !== window.self) {
      window.top.location = window.location.href;
    }
  } catch (e) {
    try {
      document.documentElement.style.display = "none";
    } catch (e2) {}
  }
})();
