// SalishTides optional PayPal tip link ("Support SalishTides").
// Reads ./data/support.json {"paypal_url": ""}.
// Stays hidden while paypal_url is empty or outside the strict allowlist:
//   - https://www.paypal.com/...
//   - https://paypal.me/...
// Never labeled "Donate": SalishVibes LLC is for-profit and gifts are not tax-deductible.
(function () {
  "use strict";

  var LABEL = "Support SalishTides";
  var NOTE = "SalishVibes LLC is a for-profit business; gifts aren't tax-deductible.";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safePayPalUrl(raw) {
    if (typeof raw !== "string") return "";
    var s = raw.trim();
    if (!s || /\s/.test(s)) return "";
    try {
      var u = new URL(s);
      if (u.protocol !== "https:") return "";
      var host = u.hostname.toLowerCase();
      if (host !== "www.paypal.com" && host !== "paypal.me") return "";
      if (u.username || u.password) return "";
      if (!u.pathname || u.pathname === "/") return "";
      return u.href;
    } catch (e) {
      return "";
    }
  }

  function renderSlot(slotEl, url) {
    var kind = slotEl.getAttribute("data-support-slot") || "footer";
    if (!url) {
      slotEl.hidden = true;
      slotEl.innerHTML = "";
      return;
    }
    var href = esc(url);
    if (kind === "menu") {
      slotEl.innerHTML =
        '<a class="panel-link support-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' + esc(LABEL) + " ↗</a>" +
        '<p class="support-note">' + esc(NOTE) + "</p>";
    } else if (kind === "sponsors") {
      slotEl.innerHTML =
        '<div class="contact-card"><div>' +
        "<h3>" + esc(LABEL) + "</h3>" +
        "<p>If SalishTides helps you plan better trips on the water, you can leave an optional tip via PayPal. " + esc(NOTE) + "</p>" +
        "</div>" +
        '<a class="cta" href="' + href + '" target="_blank" rel="noopener noreferrer">' + esc(LABEL) + " ↗</a></div>";
    } else {
      slotEl.innerHTML =
        '<a class="support-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' + esc(LABEL) + " ↗</a>" +
        '<span class="support-note"> · ' + esc(NOTE) + "</span>";
    }
    slotEl.hidden = false;
  }

  function applySupport(doc) {
    var url = safePayPalUrl(doc && doc.paypal_url);
    if (typeof document === "undefined") return url;
    document.querySelectorAll("[data-support-slot]").forEach(function (el) {
      renderSlot(el, url);
    });
    return url;
  }

  if (typeof fetch === "function" && typeof document !== "undefined") {
    var loadSupport = function () {
      (window.fetchOnce ? window.fetchOnce("./data/support.json").catch(function () { return null; }) : fetch("./data/support.json").then(function (r) { return r.ok ? r.json() : null; }))
        .then(function (doc) { applySupport(doc); })
        .catch(function () { applySupport(null); });
    };
    if (window.SalishFetch && window.SalishFetch.whenDetails) window.SalishFetch.whenDetails(loadSupport);
    else loadSupport();
  }

  window.SalishSupport = {
    LABEL: LABEL,
    NOTE: NOTE,
    safePayPalUrl: safePayPalUrl,
    applySupport: applySupport
  };
})();
