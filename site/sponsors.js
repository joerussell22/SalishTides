// SalishTides Sponsors page loader.
// Reads ./data/sponsors.json (ships empty). Every rendered sponsor carries an
// explicit "Sponsored" label and rel="sponsored noopener noreferrer".
// Zero payment code ($0).
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeUrl(u) {
    var s = String(u || "").trim();
    return /^https:\/\//i.test(s) ? s : "";
  }

  function validSponsor(item) {
    if (!item || typeof item !== "object") return false;
    if (!item.name || !String(item.name).trim()) return false;
    if (!safeUrl(item.url)) return false;
    return item.active !== false;
  }

  function renderSponsorCard(item) {
    var url = safeUrl(item.url);
    var tier = item.tier ? '<span class="badge">' + esc(item.tier) + "</span>" : "";
    var desc = item.summary ? '<p class="meta">' + esc(item.summary) + "</p>" : "";
    var region = item.region ? '<p class="meta"><strong>Area:</strong> ' + esc(item.region) + "</p>" : "";
    return '<article class="card-box is-sponsored">' +
      '<div class="card-top"><h3>' + esc(item.name) + '</h3><div class="badges"><span class="badge sponsored">Sponsored</span>' + tier + "</div></div>" +
      desc + region +
      '<div class="card-foot"><span class="meta">Paid sponsor placement</span>' +
      '<a class="cta-sec" href="' + esc(url) + '" target="_blank" rel="sponsored noopener noreferrer">Visit sponsor ↗</a></div>' +
      "</article>";
  }

  function renderSponsors(doc) {
    var listEl = document.getElementById("sponsorsList");
    var ftcEl = document.getElementById("ftcText");
    var emailText = document.getElementById("contactEmailText");
    var mailtoA = document.getElementById("contactMailto");
    var heroBtn = document.getElementById("becomeSponsorBtn");

    if (doc && doc.ftc_disclosure && ftcEl) {
      ftcEl.textContent = doc.ftc_disclosure;
    }
    var email = doc && typeof doc.contact_email === "string" && doc.contact_email.indexOf("@") > 0
      ? doc.contact_email.trim() : "sponsors@salishtides.example";
    var mailHref = "mailto:" + email + "?subject=" + encodeURIComponent("SalishTides Sponsorship Inquiry");
    if (emailText) emailText.textContent = email;
    if (mailtoA) mailtoA.setAttribute("href", mailHref);
    if (heroBtn) heroBtn.setAttribute("href", mailHref);

    if (!listEl) return;
    var items = ((doc && doc.sponsors) || []).filter(validSponsor);
    if (!items.length) {
      listEl.innerHTML = '<div class="empty"><h3>No active sponsors yet</h3>' +
        "<p>SalishTides ships with no invented sponsors and no online ad network. Verified sponsors will appear here once partnerships open.</p></div>";
      return;
    }
    listEl.innerHTML = '<div class="grid">' + items.map(renderSponsorCard).join("") + "</div>";
  }

  if (typeof fetch === "function" && typeof document !== "undefined") {
    fetch("./data/sponsors.json")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (doc) { if (doc) renderSponsors(doc); })
      .catch(function () { /* keep static empty state */ });
  }

  window.SalishSponsors = {
    validSponsor: validSponsor,
    renderSponsorCard: renderSponsorCard,
    renderSponsors: renderSponsors
  };
})();
