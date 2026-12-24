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

  // Fail closed: reject empty, malformed, or reserved RFC 2606 placeholder emails.
  function safeEmail(raw) {
    if (typeof raw !== "string") return "";
    var s = raw.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "";
    var dom = s.split("@")[1].toLowerCase();
    if (dom === "example.com" || dom === "example.org" || dom === "example.net" || /\.example$/.test(dom)) return "";
    return s;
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

  function renderSponsors(doc, isError) {
    var listEl = document.getElementById("sponsorsList");
    var ftcEl = document.getElementById("ftcText");
    var contactNote = document.getElementById("contactNote");
    var mailtoA = document.getElementById("contactMailto");
    var heroBtn = document.getElementById("becomeSponsorBtn");

    if (doc && doc.ftc_disclosure && ftcEl) {
      ftcEl.textContent = doc.ftc_disclosure;
    }
    var email = safeEmail(doc && doc.contact_email);
    if (email) {
      var mailHref = "mailto:" + email + "?subject=" + encodeURIComponent("SalishTides Sponsorship Inquiry");
      if (mailtoA) { mailtoA.setAttribute("href", mailHref); mailtoA.hidden = false; }
      if (heroBtn) { heroBtn.setAttribute("href", mailHref); heroBtn.hidden = false; }
      if (contactNote) {
        contactNote.textContent = "Interested in supporting SalishTides? Reach out directly by email. No online checkout is active.";
      }
    } else {
      if (mailtoA) { mailtoA.hidden = true; mailtoA.removeAttribute("href"); }
      if (heroBtn) { heroBtn.hidden = true; heroBtn.removeAttribute("href"); }
      if (contactNote) {
        contactNote.textContent = "Sponsorship inquiries will open once the site owner publishes a contact address. No online payment or automated checkout is active yet.";
      }
    }

    if (!listEl) return;
    if (isError) {
      listEl.innerHTML = '<div class="empty is-error" role="alert"><h3>Sponsor list unavailable right now</h3>' +
        "<p>Check your connection and try again. No placeholder sponsors are shown.</p>" +
        '<div class="hero-actions"><button type="button" class="cta-sec" id="retrySponsorsBtn">Retry</button></div></div>';
      var rb = document.getElementById("retrySponsorsBtn");
      if (rb) rb.addEventListener("click", loadSponsors);
      return;
    }
    var items = ((doc && doc.sponsors) || []).filter(validSponsor);
    if (!items.length) {
      listEl.innerHTML = '<div class="empty"><h3>No active sponsors yet</h3>' +
        "<p>SalishTides ships with no invented sponsors and no online ad network. Verified sponsors will appear here once partnerships open.</p></div>";
      return;
    }
    listEl.innerHTML = '<div class="grid">' + items.map(renderSponsorCard).join("") + "</div>";
  }

  function loadSponsors() {
    if (typeof fetch !== "function" || typeof document === "undefined") return;
    fetch("./data/sponsors.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (doc) { renderSponsors(doc, false); })
      .catch(function () { renderSponsors(null, true); });
  }

  if (typeof fetch === "function" && typeof document !== "undefined") {
    loadSponsors();
  }

  window.SalishSponsors = {
    safeEmail: safeEmail,
    validSponsor: validSponsor,
    renderSponsorCard: renderSponsorCard,
    renderSponsors: renderSponsors
  };
})();
