// SalishTides Local Guides & Charters directory.
// Reads ./data/guides.json (built from data/guides/listings.json; ships empty).
// Fail-closed rule: UNVERIFIED LISTINGS NEVER SHOW.
// Every sponsored listing carries an explicit "Sponsored" badge and rel="sponsored".
(function () {
  "use strict";

  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var DEFAULT_SUBMIT_URL = "https://github.com/joerussell22/SalishTides/issues/new?template=guide-listing.yml";
  var DEFAULT_WDFW_URL = "https://wdfw.wa.gov/fishing/commercial/charters-guides";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeHttps(u) {
    var s = String(u || "").trim();
    return /^https:\/\//i.test(s) ? s : "";
  }

  function safeContact(u) {
    var s = String(u || "").trim();
    if (/^https:\/\//i.test(s)) return s;
    if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+/i.test(s)) return s;
    return "";
  }

  function normalizeText(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  // Fail-closed verification gate: unverified listings NEVER render.
  function isVerifiedListing(item) {
    if (!item || typeof item !== "object") return false;
    if (!item.business_name || !String(item.business_name).trim()) return false;
    if (!item.port || !String(item.port).trim()) return false;
    if (!safeContact(item.contact_url)) return false;
    if (!Array.isArray(item.species) || !item.species.length) return false;
    var v = item.verification;
    if (!v || typeof v !== "object") return false;
    if (v.status !== "verified") return false;
    if (!DATE_RE.test(String(v.checked_on || ""))) return false;
    if (!safeHttps(v.license_lookup_url)) return false;
    var hasWdfw = typeof v.wdfw_guide_license === "string" && v.wdfw_guide_license.trim().length > 0;
    var hasUscg = typeof v.uscg_captain_license === "string" && v.uscg_captain_license.trim().length > 0;
    return hasWdfw || hasUscg;
  }

  // Only use trip styles confirmed by the operator during listing review.
  var tripLabels = { bank: "From the bank", angler_boat: "On your boat", guide_boat: "On the guide’s boat" };

  function tripStyles(item) {
    var styles = item.trip_styles;
    if (!Array.isArray(styles) || !styles.every(function (key, i) {
      return typeof key === "string" && Object.prototype.hasOwnProperty.call(tripLabels, key) && styles.indexOf(key) === i;
    })) return [];
    return styles;
  }

  function serviceLabel(t) {
    if (t === "charter") return "Charter boat";
    if (t === "both") return "Guide & charter";
    return "Fishing guide";
  }

  function matchesType(item, wantType) {
    if (!wantType) return true;
    var t = item.service_type || "guide";
    return t === wantType || t === "both";
  }

  function filterListings(listings, opts) {
    opts = opts || {};
    var portQ = normalizeText(opts.port || "");
    var speciesQ = normalizeText(opts.species || "");
    var typeQ = String(opts.type || "").toLowerCase();
    return (listings || []).filter(isVerifiedListing).filter(function (item) {
      if (!matchesType(item, typeQ)) return false;
      if (opts.style && tripStyles(item).indexOf(opts.style) === -1) return false;
      if (speciesQ) {
        var spHit = (item.species || []).some(function (sp) {
          return normalizeText(sp).indexOf(speciesQ) >= 0;
        });
        if (!spHit) return false;
      }
      if (portQ) {
        var hay = normalizeText(
          [item.port, item.business_name].concat(item.home_waters || [], item.units || []).join(" ")
        );
        if (hay.indexOf(portQ) < 0) return false;
      }
      return true;
    });
  }

  function renderCard(item) {
    if (!isVerifiedListing(item)) return "";
    var v = item.verification;
    var sponsored = item.sponsored === true;
    var contact = safeContact(item.contact_url);
    var isMail = /^mailto:/i.test(contact);
    var rel = sponsored ? "sponsored noopener noreferrer" : "noopener noreferrer";
    var badges = '<span class="badge">' + esc(serviceLabel(item.service_type)) + "</span>" +
      '<span class="badge verified">Verified</span>' +
      (sponsored ? '<span class="badge sponsored">Sponsored</span>' : "");
    var waters = Array.isArray(item.home_waters) && item.home_waters.length
      ? item.home_waters.join(" · ")
      : item.port;
    var spHtml = (item.species || []).map(function (sp) {
      return '<span class="chip">' + esc(sp) + "</span>";
    }).join("");
    var styles = tripStyles(item).map(function (key) { return tripLabels[key]; });
    var creds = [];
    if (v.wdfw_guide_license) {
      creds.push("<div><strong>WDFW guide license:</strong> " + esc(v.wdfw_guide_license) + "</div>");
    }
    if (v.uscg_captain_license) {
      creds.push("<div><strong>USCG captain credential:</strong> " + esc(v.uscg_captain_license) + "</div>");
    }
    creds.push(
      "<div>Checked " + esc(v.checked_on) + ' · <a href="' + esc(safeHttps(v.license_lookup_url)) +
      '" target="_blank" rel="noopener noreferrer">License lookup ↗</a></div>'
    );
    return '<article class="card-box' + (sponsored ? " is-sponsored" : "") + '">' +
      '<div class="card-top"><h3>' + esc(item.business_name) + '</h3><div class="badges">' + badges + "</div></div>" +
      '<p class="meta"><strong>Home base:</strong> ' + esc(item.port) + " · <strong>Waters:</strong> " + esc(waters) + "</p>" +
      (styles.length ? '<p class="meta"><strong>How you’ll fish</strong> · ' + esc(styles.join(" · ")) + "</p>" : "") +
      (item.summary ? '<p class="meta">' + esc(item.summary) + "</p>" : "") +
      '<div class="chips">' + spHtml + "</div>" +
      '<div class="ver-box">' + creds.join("") + "</div>" +
      '<div class="card-foot">' +
      (sponsored ? '<span class="meta">Paid sponsored listing</span>' : '<span class="meta">Standard verified listing</span>') +
      '<a class="cta-sec" href="' + esc(contact) + '"' + (isMail ? "" : ' target="_blank"') + ' rel="' + rel + '">' +
      (isMail ? "Email operator" : "Website / booking ↗") + "</a></div>" +
      "</article>";
  }

  // ---- page wiring ----
  var state = { doc: null, port: "", species: "", type: "", style: "", error: false };

  function readQuery() {
    if (typeof window === "undefined" || !window.location) return;
    try {
      var params = new URLSearchParams(window.location.search);
      var p = params.get("port") || params.get("area") || "";
      if (p) state.port = p.replace(/-/g, " ").trim();
      var sp = params.get("species") || "";
      if (sp) state.species = sp.trim().toLowerCase();
      var ty = params.get("type") || "";
      if (ty === "guide" || ty === "charter") state.type = ty;
    } catch (e) { /* ignore malformed query */ }
  }

  function paint() {
    var listEl = document.getElementById("guidesList");
    var countEl = document.getElementById("guidesCount");
    var activeBar = document.getElementById("activePortBar");
    var submitUrl = (state.doc && safeHttps(state.doc.submission_url)) || DEFAULT_SUBMIT_URL;
    var allVerified = ((state.doc && state.doc.listings) || []).filter(isVerifiedListing);
    var shown = filterListings(allVerified, state);

    if (countEl) {
      countEl.textContent = state.error
        ? "Directory unavailable"
        : shown.length === 1
          ? "1 verified listing"
          : shown.length + " verified listings";
    }
    if (activeBar) {
      if (state.port) {
        activeBar.hidden = false;
        activeBar.innerHTML = '<span>Showing results matching <strong>' + esc(state.port) + '</strong></span>' +
          '<button type="button" class="cta-sec" id="clearPortBtn">Clear location</button>';
        var cb = document.getElementById("clearPortBtn");
        if (cb) {
          cb.addEventListener("click", function () {
            state.port = "";
            var inp = document.getElementById("portFilter");
            if (inp) inp.value = "";
            paint();
          });
        }
      } else {
        activeBar.hidden = true;
        activeBar.innerHTML = "";
      }
    }
    if (!listEl) return;
    if (state.error) {
      listEl.innerHTML = '<div class="empty is-error" role="alert"><h3>Verified guide directory unavailable right now</h3>' +
        "<p>Check your connection and try again. No unverified or placeholder listings are shown.</p>" +
        '<div class="hero-actions"><button type="button" class="cta-sec" id="retryGuidesBtn">Retry</button></div></div>';
      var rtb = document.getElementById("retryGuidesBtn");
      if (rtb) rtb.addEventListener("click", loadGuides);
      return;
    }
    if (!shown.length) {
      var hasFilter = !!(state.port || state.species || state.type || state.style);
      var heading = state.port
        ? "No verified guides or charters listed for " + esc(state.port) + " yet"
        : hasFilter
          ? "No verified listings match these filters"
          : "No verified guides or charters listed yet";
      var body = allVerified.length === 0
        ? "Know a guide you’d recommend? Send them this page. Standard listings are free, and we check each operator’s credentials before they appear here."
        : "Try clearing one of the filters above, or list a verified guide service or charter operating in this area.";
      listEl.innerHTML = '<div class="empty"><h3>' + heading + "</h3><p>" + body + "</p>" +
        '<div class="hero-actions"><a class="cta" href="' + esc(submitUrl) + '" target="_blank" rel="noopener noreferrer">List your service for free ↗</a>' +
        (hasFilter ? '<button type="button" class="cta-sec" id="resetFiltersBtn">Clear filters</button>' : "") +
        "</div></div>";
      var rb = document.getElementById("resetFiltersBtn");
      if (rb) {
        rb.addEventListener("click", function () {
          state.port = "";
          state.species = "";
          state.type = "";
          state.style = "";
          syncControls();
          paint();
        });
      }
      return;
    }
    listEl.innerHTML = '<div class="grid">' + shown.map(renderCard).join("") + "</div>";
  }

  function syncControls() {
    var inp = document.getElementById("portFilter");
    if (inp) inp.value = state.port;
    var sel = document.getElementById("speciesFilter");
    if (sel) sel.value = state.species;
    var style = document.getElementById("tripStyleFilter");
    if (style) style.value = state.style;
    document.querySelectorAll(".seg button[data-type]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-type") === state.type ? "true" : "false");
    });
  }

  function showTripOptions(listings) {
    var select = document.getElementById("tripStyleFilter");
    var label = document.getElementById("tripStyleLabel");
    if (!select || !label) return;
    var verified = listings.filter(isVerifiedListing);
    select.options.length = 1;
    Object.keys(tripLabels).forEach(function (key) {
      if (verified.some(function (item) { return tripStyles(item).indexOf(key) !== -1; })) {
        select.add(new Option(tripLabels[key], key));
      }
    });
    label.hidden = select.options.length === 1;
    select.value = state.style;
    state.style = select.value;
  }

  function loadGuides() {
    if (typeof fetch !== "function") { paint(); return; }
    fetch("./data/guides.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (doc) {
        state.doc = doc;
        state.error = false;
        showTripOptions((doc && doc.listings) || []);
        var subBtn = document.getElementById("submitGuideBtn");
        if (subBtn && doc && safeHttps(doc.submission_url)) subBtn.href = doc.submission_url;
        var wdfwA = document.getElementById("wdfwLookupLink");
        if (wdfwA && doc && safeHttps(doc.wdfw_license_lookup_url)) wdfwA.href = doc.wdfw_license_lookup_url;
        paint();
      })
      .catch(function () {
        state.doc = null;
        state.error = true;
        paint();
      });
  }

  function init() {
    if (typeof document === "undefined") return;
    readQuery();
    syncControls();

    var inp = document.getElementById("portFilter");
    if (inp) {
      inp.addEventListener("input", function () {
        state.port = inp.value.trim();
        paint();
      });
    }
    var sel = document.getElementById("speciesFilter");
    if (sel) {
      sel.addEventListener("change", function () {
        state.species = sel.value;
        paint();
      });
    }
    document.querySelectorAll(".seg button[data-type]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.type = b.getAttribute("data-type") || "";
        syncControls();
        paint();
      });
    });

    var style = document.getElementById("tripStyleFilter");
    if (style) style.addEventListener("change", function () {
      state.style = style.value;
      paint();
    });
    loadGuides();
  }

  if (typeof document !== "undefined") {
    init();
  }

  window.SalishGuides = {
    isVerifiedListing: isVerifiedListing,
    filterListings: filterListings,
    renderCard: renderCard,
    normalizeText: normalizeText
  };
})();
