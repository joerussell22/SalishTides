// Privacy-first visitor counting via Cloudflare Web Analytics (cookieless).
// Reads token from window.SALISH_CONFIG.cloudflareBeaconToken (site/config.js).
// Fails closed: if the token is empty, whitespace, or malformed, loads no beacon.
(function () {
  "use strict";

  // Note on SRI: Cloudflare serves beacon.min.js at an unversioned rolling URL
  // (Cache-Control: max-age=86400) with no fixed versioned URL, so pinning a
  // static integrity hash would break whenever Cloudflare updates the beacon.
  var BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";
  var TOKEN_RE = /^[A-Za-z0-9_-]{1,128}$/;

  function cleanToken(raw) {
    if (typeof raw !== "string") return "";
    var s = raw.trim();
    return TOKEN_RE.test(s) ? s : "";
  }

  function initAnalytics(overrideToken) {
    if (typeof document === "undefined") return null;
    var raw = overrideToken !== undefined
      ? overrideToken
      : (window.SALISH_CONFIG && window.SALISH_CONFIG.cloudflareBeaconToken);
    var token = cleanToken(raw);
    if (!token) return null;
    if (document.querySelector('script[src="' + BEACON_SRC + '"]')) return null;

    var s = document.createElement("script");
    s.defer = true;
    s.src = BEACON_SRC;
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: token }));
    (document.head || document.body || document.documentElement).appendChild(s);
    return s;
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { initAnalytics(); }, { once: true });
    } else {
      initAnalytics();
    }
  }

  window.SalishAnalytics = {
    BEACON_SRC: BEACON_SRC,
    cleanToken: cleanToken,
    initAnalytics: initAnalytics
  };
})();
