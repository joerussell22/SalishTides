/* The Dock — Salish Tides community hub logic.
   Zero backend, strict CSP, zero fake posts/counts, client-side privacy scrubber,
   and plain-link spot sharing sourced strictly from public repo datasets. */
(function () {
  "use strict";

  var ISSUE_URL = "https://github.com/joerussell22/SalishTides/issues/new?template=trip-report.yml";

  var EMAIL_RE = /\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b/g;
  var PHONE_RE = /(?<!\d)(?:\+?1[\s.\-]?)?(?:\(\s*[2-9]\d{2}\s*\)|[2-9]\d{2})[\s.\-]\d{3}[\s.\-]\d{4}(?!\d)|(?<!\d)\+\d{1,3}[\s.\-]?\d{2,4}[\s.\-]?\d{3,4}[\s.\-]?\d{3,4}(?!\d)/g;
  var GPS_DMS_RE = /\b(?:[1-8]?\d|1[0-7]\d)\s*(?:°|deg\.?)\s*[0-5]?\d\s*['’′]\s*[0-5]?\d(?:\.\d+)?\s*(?:"|”|″|''|sec\.?)?\s*[NSEWnsew]?\b/g;
  var GPS_DDM_RE = /\b(?:[1-8]?\d|1[0-7]\d)\s*(?:°|deg\.?|\s)\s*[0-5]?\d\.\d+\s*['’′]?\s*[NSEWnsew]?\b/g;
  var GPS_DD_PAIR_RE = /(?<!\d)[+-]?(?:[1-8]?\d|90)\.\d{3,}\s*°?\s*[NSns]?\s*[,;/\s]\s*[+-]?(?:1[0-7]\d|0?\d{1,2})\.\d{3,}\s*°?\s*[EWew]?(?!\d)/g;
  var GPS_DD_LABELED_RE = /\b(?:[1-8]?\d|90)\.\d{2,}\s*°?\s*[NSns]\b|\b(?:1[0-7]\d|0?\d{1,2})\.\d{2,}\s*°?\s*[EWew]\b/g;

  var MINOR_NAME_PATTERNS = [
    /\b(?:[Mm]y|[Oo]ur)\s+(?:son|daughter|kid|child|grandson|granddaughter|nephew|niece|toddler|baby)\s+[A-Z][a-z]{1,24}\b/,
    /\b(?:son|daughter|grandson|granddaughter|nephew|niece)\s*[,:-]?\s*(?:named|called)\s+[A-Z][a-z]{1,24}\b/,
    /\b(?:minor|child|kid)\s*(?:name|named)\s*[:=\-]?\s*[A-Za-z]{2,24}\b/i,
    /\b(?:[4-9]|1[0-7])\s*[- ]?year[- ]?old\s+[A-Z][a-z]{1,24}\b/,
    /\bminor\s*:\s*\S+/i
  ];
  var PRIVATE_MARKER_PATTERNS = [
    /\b(?:home|street|mailing)\s+address\b/i,
    /\b(?:license|licence|dl|driver'?s?\s*license|ssn)\s*(?:#|no\.?|number)\s*[:=]?\s*[A-Za-z0-9\-]{3,}\b/i,
    /\bprivate\s+note[s]?\s*:/i
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeExternalUrl(u) {
    var s = String(u || "").trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }

  function safeLocalHref(u) {
    var s = String(u || "").trim();
    return /^\.\//.test(s) ? s : "";
  }

  function testRegex(re, text) {
    re.lastIndex = 0;
    return re.test(text);
  }

  /**
   * Privacy scrubber: detects GPS coordinates (DD/DDM/DMS), email addresses,
   * phone numbers, potential minor-name markers, and private-note markers.
   */
  function scrubPrivacy(input) {
    var text = String(input == null ? "" : input);
    var issues = [];
    var redactable = false;

    if (testRegex(GPS_DMS_RE, text)) {
      issues.push("GPS coordinates (DMS format) detected — remove or redact before sharing.");
      redactable = true;
    }
    if (testRegex(GPS_DDM_RE, text)) {
      issues.push("GPS coordinates (DDM format) detected — remove or redact before sharing.");
      redactable = true;
    }
    if (testRegex(GPS_DD_PAIR_RE, text) || testRegex(GPS_DD_LABELED_RE, text)) {
      issues.push("GPS coordinates (decimal degrees) detected — use a general water name only.");
      redactable = true;
    }
    if (testRegex(EMAIL_RE, text)) {
      issues.push("Email address detected — personal emails are not allowed in public reports.");
      redactable = true;
    }
    if (testRegex(PHONE_RE, text)) {
      issues.push("Phone number detected — personal phone numbers are not allowed in public reports.");
      redactable = true;
    }
    for (var i = 0; i < MINOR_NAME_PATTERNS.length; i++) {
      if (MINOR_NAME_PATTERNS[i].test(text)) {
        issues.push("Possible name of a minor detected — do not name minors in public reports.");
        break;
      }
    }
    for (var j = 0; j < PRIVATE_MARKER_PATTERNS.length; j++) {
      if (PRIVATE_MARKER_PATTERNS[j].test(text)) {
        issues.push("Possible private information (address, license #, or private note) detected.");
        break;
      }
    }

    var redacted = text
      .replace(GPS_DMS_RE, "[REDACTED GPS]")
      .replace(GPS_DDM_RE, "[REDACTED GPS]")
      .replace(GPS_DD_PAIR_RE, "[REDACTED GPS]")
      .replace(GPS_DD_LABELED_RE, "[REDACTED GPS]")
      .replace(EMAIL_RE, "[REDACTED EMAIL]")
      .replace(PHONE_RE, "[REDACTED PHONE]");

    return {
      ok: issues.length === 0,
      blocked: issues.length > 0,
      redactable: redactable,
      issues: issues,
      redacted: redacted
    };
  }

  function validateReportDraft(draft) {
    draft = draft || {};
    var water = String(draft.water || "").trim();
    var date = String(draft.date || "").trim();
    var region = String(draft.region || "Puget Sound").trim();
    var conditions = String(draft.conditions || "").trim();
    var species = String(draft.species || "").trim();
    var method = String(draft.method || "").trim();
    var notes = String(draft.notes || "").trim();
    var source = String(draft.source || "").trim();

    var combined = [water, conditions, species, method, notes, source].join("\n");
    var privacy = scrubPrivacy(combined);
    var missing = [];
    if (!water) missing.push("general water name");
    if (!date) missing.push("trip date");
    if (!conditions) missing.push("tide phase / flow / conditions");
    if (!notes) missing.push("honest observation notes");

    return {
      region: region,
      water: water,
      date: date,
      conditions: conditions,
      species: species,
      method: method,
      notes: notes,
      source: source,
      attested: !!draft.attested,
      privacy: privacy,
      missing: missing,
      ready: !privacy.blocked && missing.length === 0 && !!draft.attested
    };
  }

  function buildReportText(draft) {
    var v = validateReportDraft(draft);
    var lines = [
      "Region: " + (v.region || "Puget Sound"),
      "Water: " + (v.water || "—"),
      "Date: " + (v.date || "—"),
      "Conditions: " + (v.conditions || "—")
    ];
    if (v.species) lines.push("Species: " + v.species);
    if (v.method) lines.push("Method: " + v.method);
    lines.push("");
    lines.push(v.notes || "(Add your observation notes)");
    lines.push("");
    lines.push("Source: " + (v.source || "Anonymous public angler report"));
    lines.push("#SalishTides · General water only · Verify rules with WDFW before fishing");
    return lines.join("\n");
  }

  function buildSharePayload(item, baseHref) {
    if (!item || !item.relHref || !item.title) return null;
    var resolved = item.relHref;
    try {
      resolved = new URL(item.relHref, baseHref || (typeof location !== "undefined" ? location.href : "https://example.invalid/")).href;
    } catch (e) {}
    var text = item.title + (item.summary ? " — " + item.summary : "") + " · Salish Tides (Planning only — not for navigation.)";
    var check = scrubPrivacy(text + " " + resolved);
    if (check.blocked) {
      return { blocked: true, issues: check.issues, url: resolved, text: "", links: {} };
    }
    var encText = encodeURIComponent(text);
    var encUrl = encodeURIComponent(resolved);
    return {
      blocked: false,
      issues: [],
      url: resolved,
      text: text,
      links: {
        x: "https://x.com/intent/tweet?text=" + encText + "&url=" + encUrl,
        facebook: "https://www.facebook.com/sharer/sharer.php?u=" + encUrl,
        whatsapp: "https://wa.me/?text=" + encodeURIComponent(text + " " + resolved),
        sms: "sms:?body=" + encodeURIComponent(text + " " + resolved),
        email: "mailto:?subject=" + encodeURIComponent(item.title + " · Salish Tides") + "&body=" + encodeURIComponent(text + "\n\n" + resolved)
      }
    };
  }

  function renderDigest(container, noteEl, data) {
    if (!container) return;
    var items = data && Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      container.innerHTML =
        '<div class="dock-empty"><p><strong>No verified weekly digest items published yet.</strong></p>' +
        '<p>Check <a class="dock-inline-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">WDFW emergency rules ↗</a> before every trip.</p></div>';
      if (noteEl) noteEl.textContent = "";
      return;
    }
    container.innerHTML = items.map(function (it) {
      var href = safeLocalHref(it.local_href) || safeExternalUrl(it.url) || "#";
      var isExternal = !safeLocalHref(it.local_href) && /^https?:\/\//i.test(href);
      var tone = it.tag_tone === "go" ? "dock-tag-go" : it.tag_tone === "caution" ? "dock-tag-caution" : "dock-tag-quiet";
      var checked = it.date_checked ? " · source checked " + esc(it.date_checked) : "";
      var leave = isExternal ? " ↗" : "";
      var attrs = isExternal ? ' target="_blank" rel="noopener noreferrer" title="Leaves Salish Tides for ' + esc(it.source_name || "external site") + '"' : "";
      return '<a class="dock-digest-row" href="' + esc(href) + '"' + attrs + '>' +
        '<span class="dock-digest-when">' + esc(it.region || "Statewide") + '</span>' +
        '<span class="dock-digest-body">' +
          '<strong>' + esc(it.headline) + leave + '</strong>' +
          '<small>' + esc(it.detail) + '</small>' +
          '<span class="dock-digest-meta">' + esc(it.date_label || "") + (it.source_name ? " · " + esc(it.source_name) : "") + checked + '</span>' +
        '</span>' +
        '<span class="dock-tag ' + tone + '">' + esc(it.tag || "Info") + '</span>' +
      '</a>';
    }).join("");
    if (noteEl && data && data.note) noteEl.textContent = data.note;
  }

  function renderReports(container, data, region) {
    if (!container) return;
    var all = data && Array.isArray(data.reports) ? data.reports : [];
    var chosen = region && region !== "All"
      ? all.filter(function (r) { return r && r.region === region; })
      : all;
    if (!chosen.length) {
      var scopeText = region && region !== "All" ? " for " + esc(region) : "";
      container.innerHTML =
        '<div class="dock-empty">' +
          '<p><strong>No verified angler reports published yet' + scopeText + '.</strong></p>' +
          '<p>Submitted reports appear here only after privacy screening (general water only — no GPS, emails, phone numbers, or minor names) and explicit local approval via <code>scripts/import_dock_report.py --approve</code>.</p>' +
          '<a class="dock-inline-link" href="#report">Draft a general-water report below</a>' +
        '</div>';
      return;
    }
    container.innerHTML = '<div class="dock-grid">' + chosen.map(function (r) {
      var srcUrl = safeExternalUrl(r.source_url);
      var srcHtml = srcUrl
        ? 'via <a class="dock-card-link" href="' + esc(srcUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(r.source || "Source") + ' ↗</a>'
        : 'via ' + esc(r.source || "Verified local report");
      var tags = [];
      if (r.region) tags.push(r.region);
      if (r.method) tags.push(r.method);
      if (Array.isArray(r.species)) tags = tags.concat(r.species);
      var tagHtml = tags.length
        ? '<p class="dock-card-why">' + esc(tags.join(" · ")) + '</p>'
        : "";
      return '<article class="dock-card">' +
        '<div class="dock-card-top"><h3>' + esc(r.water) + '</h3><span class="dock-card-date">' + esc(r.date) + '</span></div>' +
        '<p><strong>Conditions:</strong> ' + esc(r.conditions) + '</p>' +
        '<p>' + esc(r.notes) + '</p>' +
        tagHtml +
        '<p class="dock-card-why">' + srcHtml + (r.approved_utc ? ' · approved ' + esc(String(r.approved_utc).slice(0, 10)) : '') + '</p>' +
      '</article>';
    }).join("") + '</div>';
  }

  function renderDirectory(container, data, kind) {
    if (!container) return;
    var all = data && Array.isArray(data.groups) ? data.groups : [];
    var chosen = kind && kind !== "All"
      ? all.filter(function (g) { return g && g.kind === kind; })
      : all;
    if (!chosen.length) {
      container.innerHTML = '<div class="dock-empty"><p>No directory entries match this filter.</p></div>';
      return;
    }
    container.innerHTML = chosen.map(function (g) {
      var url = safeExternalUrl(g.url);
      var isHttp = /^http:\/\//i.test(url);
      var warnText = isHttp ? "External HTTP site (leaves Salish Tides)" : "Leaves Salish Tides";
      return '<article class="dock-card">' +
        '<span class="dock-card-kind">' + esc(g.kind || "Community") + '</span>' +
        '<h3>' + esc(g.name) + '</h3>' +
        '<p>' + esc(g.summary) + '</p>' +
        '<p class="dock-card-why"><strong>Best for:</strong> ' + esc(g.best_for || "") + '</p>' +
        (url ? '<a class="dock-card-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" aria-label="Open ' + esc(g.name) + ' (' + esc(warnText) + ')">Open ' + esc(g.name) + ' ↗<span class="dock-leave-badge">(' + (isHttp ? "HTTP · external" : "external") + ')</span></a>' : '') +
      '</article>';
    }).join("");
  }

  function wireTabs(containerId, attr, onPick) {
    var root = document.getElementById(containerId);
    if (!root) return;
    root.addEventListener("click", function (e) {
      var btn = e.target.closest("button[" + attr + "]");
      if (!btn) return;
      var btns = root.querySelectorAll("button[" + attr + "]");
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i] === btn;
        btns[i].classList.toggle("is-on", on);
        btns[i].setAttribute("aria-selected", String(on));
      }
      onPick(btn.getAttribute(attr));
    });
    root.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      var btns = Array.prototype.slice.call(root.querySelectorAll("button[" + attr + "]"));
      var idx = btns.indexOf(document.activeElement);
      if (idx < 0) return;
      e.preventDefault();
      var next = btns[(idx + (e.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
      next.focus();
      next.click();
    });
  }

  function copyText(text, msgEl, okLabel) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(function () {
        if (msgEl) msgEl.textContent = okLabel;
        return true;
      }).catch(function () {
        return fallbackCopy(text, msgEl, okLabel);
      });
    }
    return Promise.resolve(fallbackCopy(text, msgEl, okLabel));
  }

  function fallbackCopy(text, msgEl, okLabel) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      if (msgEl) msgEl.textContent = ok ? okLabel : "Select the preview text and copy manually.";
      return ok;
    } catch (e) {
      if (msgEl) msgEl.textContent = "Select the preview text and copy manually.";
      return false;
    }
  }

  function fetchJson(path) {
    return fetch(path, { credentials: "omit" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function initBuilder() {
    var ids = {
      region: document.getElementById("rptRegion"),
      water: document.getElementById("rptWater"),
      date: document.getElementById("rptDate"),
      conditions: document.getElementById("rptConditions"),
      species: document.getElementById("rptSpecies"),
      method: document.getElementById("rptMethod"),
      notes: document.getElementById("rptNotes"),
      source: document.getElementById("rptSource"),
      attest: document.getElementById("rptAttest")
    };
    var statusEl = document.getElementById("privacyStatus");
    var previewEl = document.getElementById("rptPreview");
    var redactBtn = document.getElementById("redactBtn");
    var copyBtn = document.getElementById("copyReportBtn");
    var issueLink = document.getElementById("openIssueLink");
    var msgEl = document.getElementById("reportActionMsg");
    if (!ids.water || !statusEl || !previewEl) return;

    function getDraft() {
      return {
        region: ids.region.value,
        water: ids.water.value,
        date: ids.date.value,
        conditions: ids.conditions.value,
        species: ids.species.value,
        method: ids.method.value,
        notes: ids.notes.value,
        source: ids.source.value,
        attested: ids.attest.checked
      };
    }

    function update() {
      var draft = getDraft();
      var v = validateReportDraft(draft);
      var anyTyped = !!(v.water || v.conditions || v.notes || v.species || v.method || v.source);

      previewEl.textContent = anyTyped
        ? buildReportText(draft)
        : "Fill in the fields above to generate a formatted trip report preview.";

      if (redactBtn) redactBtn.hidden = !v.privacy.redactable;

      if (v.privacy.blocked) {
        statusEl.className = "dock-status is-blocked";
        statusEl.innerHTML = "<p><strong>Blocked by privacy scrubber:</strong> Fix these before copying or submitting:</p><ul>" +
          v.privacy.issues.map(function (it) { return "<li>" + esc(it) + "</li>"; }).join("") + "</ul>";
        if (copyBtn) copyBtn.disabled = true;
        if (issueLink) issueLink.setAttribute("aria-disabled", "true");
      } else if (!anyTyped) {
        statusEl.className = "dock-status is-neutral";
        statusEl.innerHTML = "<p><strong>Privacy check ready.</strong> Enter your trip details to screen and preview your report.</p>";
        if (copyBtn) copyBtn.disabled = true;
        if (issueLink) issueLink.removeAttribute("aria-disabled");
      } else if (v.missing.length > 0 || !v.attested) {
        statusEl.className = "dock-status is-neutral";
        var todo = [];
        if (v.missing.length) todo.push("Add: " + v.missing.join(", "));
        if (!v.attested) todo.push("Check the privacy attestation box");
        statusEl.innerHTML = "<p><strong>No privacy flags found.</strong> " + esc(todo.join(" · ")) + ".</p>";
        if (copyBtn) copyBtn.disabled = v.missing.length > 0;
        if (issueLink) issueLink.removeAttribute("aria-disabled");
      } else {
        statusEl.className = "dock-status is-ok";
        statusEl.innerHTML = "<p><strong>Ready to copy or submit.</strong> No GPS, emails, phone numbers, minor-name markers, or private notes detected.</p>";
        if (copyBtn) copyBtn.disabled = false;
        if (issueLink) issueLink.removeAttribute("aria-disabled");
      }

      if (issueLink) {
        issueLink.setAttribute("href", ISSUE_URL);
      }
    }

    Object.keys(ids).forEach(function (k) {
      if (!ids[k]) return;
      ids[k].addEventListener("input", update);
      ids[k].addEventListener("change", update);
    });

    if (redactBtn) {
      redactBtn.addEventListener("click", function () {
        ["water", "conditions", "species", "method", "notes", "source"].forEach(function (k) {
          if (ids[k]) ids[k].value = scrubPrivacy(ids[k].value).redacted;
        });
        if (msgEl) msgEl.textContent = "Flagged GPS, email, and phone patterns redacted. Please review before copying.";
        update();
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var v = validateReportDraft(getDraft());
        if (v.privacy.blocked) {
          if (msgEl) msgEl.textContent = "Blocked: remove flagged private details first.";
          return;
        }
        copyText(buildReportText(getDraft()), msgEl, "Copied report text (#SalishTides) ✓");
      });
    }

    if (issueLink) {
      issueLink.addEventListener("click", function (e) {
        var v = validateReportDraft(getDraft());
        if (v.privacy.blocked) {
          e.preventDefault();
          if (msgEl) msgEl.textContent = "Blocked: remove flagged private details before opening GitHub.";
        }
      });
    }

    update();
  }

  function initSharePicker() {
    var picker = document.getElementById("sharePicker");
    var scEyebrow = document.getElementById("scEyebrow");
    var scTitle = document.getElementById("scTitle");
    var scSummary = document.getElementById("scSummary");
    var scMeta = document.getElementById("scMeta");
    var urlPrev = document.getElementById("shareUrlPreview");
    var copyBtn = document.getElementById("copyShareLinkBtn");
    var openLocal = document.getElementById("shareOpenLocal");
    var msgEl = document.getElementById("shareActionMsg");
    var links = {
      x: document.getElementById("shareX"),
      facebook: document.getElementById("shareFb"),
      whatsapp: document.getElementById("shareWa"),
      sms: document.getElementById("shareSms"),
      email: document.getElementById("shareEmail")
    };
    if (!picker) return;

    var catalog = {};

    function applySelected(key) {
      var item = catalog[key];
      if (!item) return;
      var payload = buildSharePayload(item, location.href);
      if (!payload || payload.blocked) {
        if (msgEl) msgEl.textContent = "Share blocked by privacy guard.";
        return;
      }
      if (scEyebrow) scEyebrow.textContent = item.group;
      if (scTitle) scTitle.textContent = item.title;
      if (scSummary) scSummary.textContent = item.summary;
      if (scMeta) scMeta.textContent = item.meta;
      if (urlPrev) urlPrev.textContent = payload.url;
      if (openLocal) openLocal.setAttribute("href", item.relHref);
      Object.keys(links).forEach(function (k) {
        if (links[k] && payload.links[k]) links[k].setAttribute("href", payload.links[k]);
      });
      if (msgEl) msgEl.textContent = "";
    }

    Promise.all([
      fetchJson("./data/hotspots.json").catch(function () { return null; }),
      fetchJson("./data/marine_areas.geojson").catch(function () { return null; }),
      fetchJson("./data/derbies/derbies.json").catch(function () { return null; })
    ]).then(function (res) {
      var hotspots = res[0], marine = res[1], derbies = res[2];
      var html = "";
      var firstKey = "";

      if (hotspots && Array.isArray(hotspots.spots) && hotspots.spots.length) {
        html += '<optgroup label="Fishing holes (' + hotspots.spots.length + ')">';
        hotspots.spots.forEach(function (s) {
          var key = "spot:" + s.spot_id;
          var band = Array.isArray(s.prime_depth_band_ft_mllw) ? s.prime_depth_band_ft_mllw[0] + "–" + s.prime_depth_band_ft_mllw[1] + " ft MLLW" : "Depth varies";
          var maLabel = s.marine_area ? "Marine Area " + s.marine_area : (s.country === "CA" ? "Canadian water (DFO)" : "Public spot");
          catalog[key] = {
            group: "Fishing hole · " + maLabel,
            title: s.name,
            summary: band + (s.prime_tide_phase ? " · best near " + s.prime_tide_phase + " tide" : "") + ".",
            meta: maLabel,
            relHref: "./spots/" + encodeURIComponent(s.spot_id) + "/"
          };
          if (!firstKey) firstKey = key;
          html += '<option value="' + esc(key) + '">' + esc(s.name) + (s.marine_area ? " (MA " + esc(s.marine_area) + ")" : "") + '</option>';
        });
        html += "</optgroup>";
      }

      if (marine && Array.isArray(marine.features) && marine.features.length) {
        html += '<optgroup label="Marine areas (' + marine.features.length + ')">';
        marine.features.forEach(function (f) {
          var p = f && f.properties ? f.properties : {};
          if (!p.area) return;
          var key = "ma:" + p.area;
          catalog[key] = {
            group: "WDFW Marine Area",
            title: "Marine Area " + p.area + " · " + (p.name || ""),
            summary: "Public marine area reference and rules links. Check WDFW before fishing.",
            meta: "MA " + p.area,
            relHref: "./areas/ma-" + encodeURIComponent(String(p.area)) + "/"
          };
          if (!firstKey) firstKey = key;
          html += '<option value="' + esc(key) + '">Marine Area ' + esc(p.area) + " · " + esc(p.name || "") + '</option>';
        });
        html += "</optgroup>";
      }

      if (Array.isArray(derbies) && derbies.length) {
        var activeDerbies = derbies.filter(function (d) { return d && d.id && d.name && d.status !== "past"; });
        if (activeDerbies.length) {
          html += '<optgroup label="Derbies (' + activeDerbies.length + ')">';
          activeDerbies.forEach(function (d) {
            var key = "event:" + d.id;
            catalog[key] = {
              group: "Derby · " + (d.status || "Listed"),
              title: d.name,
              summary: (d.dates || "Date check required") + (d.location_town ? " · " + d.location_town : "") + ".",
              meta: d.date_checked ? "Checked " + d.date_checked : "Verify with organizer",
              relHref: "./events/" + encodeURIComponent(d.id) + "/"
            };
            if (!firstKey) firstKey = key;
            html += '<option value="' + esc(key) + '">' + esc(d.name) + '</option>';
          });
          html += "</optgroup>";
        }
      }

      if (!firstKey) {
        picker.innerHTML = '<option value="">Public datasets unavailable offline</option>';
        if (scTitle) scTitle.textContent = "Datasets unavailable";
        return;
      }
      picker.innerHTML = html;
      picker.value = firstKey;
      applySelected(firstKey);
    });

    picker.addEventListener("change", function () { applySelected(picker.value); });

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var item = catalog[picker.value];
        var payload = buildSharePayload(item, location.href);
        if (!payload || payload.blocked) {
          if (msgEl) msgEl.textContent = "Share blocked by privacy guard.";
          return;
        }
        copyText(payload.url, msgEl, "Link copied ✓");
      });
    }
  }

  function init() {
    var digestData = null, reportsData = null, dirData = null;

    fetchJson("./data/dock_digest.json")
      .then(function (d) {
        digestData = d;
        if (d && d.subtitle) {
          var sub = document.getElementById("digestSubtitle");
          if (sub) sub.textContent = d.subtitle;
        }
        renderDigest(document.getElementById("digestList"), document.getElementById("digestNote"), digestData);
      })
      .catch(function () {
        renderDigest(document.getElementById("digestList"), document.getElementById("digestNote"), { items: [] });
      });

    fetchJson("./data/dock_reports.json")
      .then(function (d) {
        reportsData = d;
        renderReports(document.getElementById("reportsPanel"), reportsData, "All");
      })
      .catch(function () {
        renderReports(document.getElementById("reportsPanel"), { reports: [] }, "All");
      });

    fetchJson("./data/dock_directory.json")
      .then(function (d) {
        dirData = d;
        renderDirectory(document.getElementById("dirGrid"), dirData, "All");
      })
      .catch(function () {
        renderDirectory(document.getElementById("dirGrid"), { groups: [] }, "All");
      });

    wireTabs("reportFilters", "data-region", function (region) {
      renderReports(document.getElementById("reportsPanel"), reportsData || { reports: [] }, region);
    });
    wireTabs("dirFilters", "data-kind", function (kind) {
      renderDirectory(document.getElementById("dirGrid"), dirData || { groups: [] }, kind);
    });

    initBuilder();
    initSharePicker();
  }

  window.SalishDock = {
    ISSUE_URL: ISSUE_URL,
    scrubPrivacy: scrubPrivacy,
    validateReportDraft: validateReportDraft,
    buildReportText: buildReportText,
    buildSharePayload: buildSharePayload,
    renderDigest: renderDigest,
    renderReports: renderReports,
    renderDirectory: renderDirectory,
    init: init
  };

  if (typeof document !== "undefined" && document.getElementById("reportBuilder")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();
