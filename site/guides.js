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

  // Only pre-reviewed public fields can reach a card. No license identifiers.
  var PUBLIC_FIELDS = ["id","business_name","port","contact_url","service_type","water_type","home_waters","species","units","sponsored","summary","verification"];
  var CHECK_FIELDS = ["status","checked_on","wdfw_verified","uscg_verified","license_lookup_url"];
  var CREDENTIAL = /(?:wdfw|uscg|oupv|mmc|licen[cs]e|credential)(?:[\s#:_./-]+(?:guide|captain|number|no|id|mmc|license|credential))*[\s#:_./-]*[a-z-]*\d/i;
  function validList(xs) {
    return Array.isArray(xs) && xs.length > 0 && xs.every(function (s) { return typeof s === "string" && s.trim(); });
  }
  function isVerifiedListing(item) {
    if (!item || typeof item !== "object" || Object.keys(item).some(function (key) { return PUBLIC_FIELDS.indexOf(key) < 0; })) return false;
    if (![item.id, item.business_name, item.port, item.contact_url].every(function (s) { return typeof s === "string" && s.trim(); })) return false;
    if (!safeContact(item.contact_url) || !validList(item.home_waters) || !validList(item.species) || typeof item.sponsored !== "boolean") return false;
    if (item.summary != null && typeof item.summary !== "string") return false;
    if (["guide", "charter", "both"].indexOf(item.service_type) < 0 || ["freshwater", "marine", "both"].indexOf(item.water_type) < 0) return false;
    if (item.units != null && !validList(item.units)) return false;
    var v = item.verification;
    if (!v || v.status !== "verified" || v.wdfw_verified !== true || typeof v.uscg_verified !== "boolean") return false;
    if (Object.keys(v).some(function (key) { return CHECK_FIELDS.indexOf(key) < 0; })) return false;
    if (v.license_lookup_url !== DEFAULT_WDFW_URL || typeof v.checked_on !== "string" || !DATE_RE.test(v.checked_on)) return false;
    var checked = Date.parse(v.checked_on + "T00:00:00Z");
    if (!isFinite(checked) || checked > Date.now() || new Date(checked).toISOString().slice(0, 10) !== v.checked_on) return false;
    if (CREDENTIAL.test(JSON.stringify(item))) return false;
    // The freshwater exception requires explicit inland units and cannot override marine evidence.
    var inland = item.service_type === "guide" && item.water_type === "freshwater" && validList(item.units) &&
      item.units.every(function (u) { return /^water:[a-z0-9/-]+$/.test(u); }) &&
      !/\b(marine|ocean|saltwater|salt water|sound|strait|coast|bay|offshore|tidal|ma\s*\d)\b/i.test(item.home_waters.join(" "));
    return inland || v.uscg_verified;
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
    var creds = ["<div>WDFW license checked</div>"];
    if (v.uscg_verified) creds.push("<div>USCG captain credential checked</div>");
    creds.push(
      "<div>Checked " + esc(v.checked_on) + ' · <a href="' + esc(safeHttps(v.license_lookup_url)) +
      '" target="_blank" rel="noopener noreferrer">License lookup ↗</a></div>'
    );
    return '<article class="card-box' + (sponsored ? " is-sponsored" : "") + '">' +
      '<div class="card-top"><h3>' + esc(item.business_name) + '</h3><div class="badges">' + badges + "</div></div>" +
      '<p class="meta"><strong>Home port:</strong> ' + esc(item.port) + " · <strong>Waters:</strong> " + esc(waters) + "</p>" +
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
  var state = { doc: null, port: "", species: "", type: "", error: false };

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
    var submitUrl = DEFAULT_SUBMIT_URL;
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
          '<button type="button" class="cta-sec" id="clearPortBtn">Show all ports</button>';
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
      var hasFilter = !!(state.port || state.species || state.type);
      var heading = state.port
        ? "No verified guides or charters listed for " + esc(state.port) + " yet"
        : hasFilter
          ? "No verified listings match these filters"
          : "No verified guides or charters listed yet";
      var body = allVerified.length === 0
        ? "We list operators after human verification. Share only public business details on the listing form. Keep license numbers and credentials private."
        : "Try clearing one of the filters above, or list a verified guide service or charter operating in this area.";
      listEl.innerHTML = '<div class="empty"><h3>' + heading + "</h3><p>" + body + "</p>" +
        '<div class="hero-actions"><a class="cta" href="' + esc(submitUrl) + '" target="_blank" rel="noopener noreferrer">List your guide service / charter ↗</a>' +
        (hasFilter ? '<button type="button" class="cta-sec" id="resetFiltersBtn">Clear filters</button>' : "") +
        "</div></div>";
      var rb = document.getElementById("resetFiltersBtn");
      if (rb) {
        rb.addEventListener("click", function () {
          state.port = "";
          state.species = "";
          state.type = "";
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
    document.querySelectorAll(".seg button[data-type]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-type") === state.type ? "true" : "false");
    });
  }

  function loadGuides() {
    if (typeof fetch !== "function") { paint(); return; }
    fetch("./data/guides.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (doc) {
        state.doc = doc;
        state.error = false;
        var subBtn = document.getElementById("submitGuideBtn");
        if (subBtn) subBtn.href = DEFAULT_SUBMIT_URL;
        var wdfwA = document.getElementById("wdfwLookupLink");
        if (wdfwA) wdfwA.href = DEFAULT_WDFW_URL;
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
