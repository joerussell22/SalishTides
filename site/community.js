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
    /\bprivate\s+note[s]?\s*:/i,
    /(?:[?#&]|%3[fF]|%26|%23)(?:gps|wp|waypoint|private(?:_note)?|pin|lat|lon|lng|coordinates?|token|address)(?:=|%3[dD])/i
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

    var combined = [region, date, water, conditions, species, method, notes, source].join("\n");
    var privacy = scrubPrivacy(combined);
    var missing = [];
    if (!water) missing.push("general water name");
    if (!date) missing.push("trip date");
    if (!conditions) missing.push("conditions");
    if (!notes) missing.push("notes");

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

  function buildSharePayload(item) {
    // The UI only supplies a validated, frozen catalogue item. The pure
    // formatter never resolves a destination from the visitor's address.
    if (!item || !item.title || item.private || item.public === false ||
        typeof item.relHref !== "string" ||
        !/^\.\/(?:spots|areas|events)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(item.relHref)) return null;
    var guard = window.SalishPublicShare;
    var base = guard ? guard.base : "https://joerussell22.github.io/SalishTides/";
    if (!base) return null;
    var resolved = new URL(item.relHref, base).href;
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
    if (noteEl) noteEl.textContent = "Dates show when a source was checked. Follow the links for current details.";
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
          '<p>A few lines about the water and the weather can help the next angler, even on a quiet day.</p><!-- Editorial review via scripts/import_dock_report.py --approve -->' +
          '<a class="dock-inline-link" href="#report">Write the first report</a>' +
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
    Array.prototype.forEach.call(root.querySelectorAll("button[" + attr + "]"), function (tab) {
      tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
      tab.setAttribute("aria-controls", attr === "data-region" ? "reportsPanel" : "dirGrid");
    });
    root.addEventListener("click", function (e) {
      var btn = e.target.closest("button[" + attr + "]");
      if (!btn) return;
      var btns = root.querySelectorAll("button[" + attr + "]");
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i] === btn;
        btns[i].classList.toggle("is-on", on);
        btns[i].setAttribute("aria-selected", String(on));
        btns[i].tabIndex = on ? 0 : -1;
      }
      onPick(btn.getAttribute(attr));
    });
    root.addEventListener("keydown", function (e) {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
      var btns = Array.prototype.slice.call(root.querySelectorAll("button[" + attr + "]"));
      var idx = btns.indexOf(document.activeElement);
      if (idx < 0) return;
      e.preventDefault();
      var next = btns[e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 :
        (idx + (e.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
      next.focus();
      next.click();
    });
  }

  function copyText(text, msgEl, okLabel) {
    function manual() {
      if (msgEl) msgEl.textContent = "Select the preview text and copy manually.";
      return false;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        return Promise.resolve(navigator.clipboard.writeText(text)).then(function () {
          if (msgEl) msgEl.textContent = okLabel;
          return true;
        }, manual);
      }
    } catch (err) { /* Clipboard access can be unavailable or denied. */ }
    return Promise.resolve(manual());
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
      if (msgEl) msgEl.textContent = "";
      var draft = getDraft();
      var v = validateReportDraft(draft);
      var anyTyped = !!(v.water || v.conditions || v.notes || v.species || v.method || v.source);

      previewEl.textContent = anyTyped
        ? buildReportText(draft)
        : "Your draft will appear here as you type.";

      if (redactBtn) redactBtn.hidden = !v.privacy.redactable;

      if (v.privacy.blocked) {
        statusEl.className = "dock-status is-blocked";
        statusEl.innerHTML = "<p><strong>Check your draft.</strong> Remove these details before sharing.</p><ul>" +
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
        if (v.missing.length) todo.push("Add your " + v.missing.join(", "));
        if (!v.attested) todo.push("Confirm that you left out private details");
        statusEl.innerHTML = "<p><strong>No privacy flags found.</strong> " + esc(todo.join(" · ")) + ".</p>";
        if (copyBtn) copyBtn.disabled = true;
        if (issueLink) issueLink.removeAttribute("aria-disabled");
      } else {
        statusEl.className = "dock-status is-ok";
        statusEl.innerHTML = "<p><strong>Ready to copy.</strong> Read the preview once more before sharing it publicly.</p>";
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
        update();
        if (msgEl) msgEl.textContent = "Removed matching coordinates and contact details. Check your draft again.";
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var draft = getDraft(), v = validateReportDraft(draft);
        if (!v.ready) {
          if (msgEl) msgEl.textContent = "Finish your report and check it for private details first.";
          return;
        }
        copyText(buildReportText(draft), msgEl, "Copied report text (#SalishTides) ✓");
      });
    }

    if (issueLink) {
      issueLink.addEventListener("click", function (e) {
        var v = validateReportDraft(getDraft());
        if (v.privacy.blocked) {
          e.preventDefault();
          if (msgEl) msgEl.textContent = "Remove flagged private details before opening GitHub.";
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

    var catalog = Object.create(null);
    function sharingReady(ready) {
      if (copyBtn) copyBtn.disabled = !ready;
      [openLocal].concat(Object.values(links)).forEach(function (a) {
        if (!a) return;
        a.hidden = !ready;
        if (!ready) a.removeAttribute("href");
      });
      if (!ready && urlPrev) urlPrev.textContent = "No place selected";
    }
    sharingReady(false);

    function applySelected(key) {
      sharingReady(false);
      var item = catalog[key];
      var payload = buildSharePayload(item);
      if (!payload || payload.blocked) {
        if (msgEl) msgEl.textContent = key ? "Choose a verified public place." : "";
        if (scEyebrow) scEyebrow.textContent = "Washington waters";
        if (scTitle) scTitle.textContent = "Select a place";
        if (scSummary) scSummary.textContent = "Preview the public guide link here.";
        if (scMeta) scMeta.textContent = "Field Book";
        return;
      }
      sharingReady(true);
      if (scEyebrow) scEyebrow.textContent = item.group;
      if (scTitle) scTitle.textContent = item.title;
      if (scSummary) scSummary.textContent = item.summary;
      if (scMeta) scMeta.textContent = item.meta;
      if (urlPrev) urlPrev.textContent = payload.url;
      if (openLocal) openLocal.setAttribute("href", payload.url);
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
      var guard = window.SalishPublicShare;
      if (guard) catalog = guard.dockCatalog(hotspots, marine, derbies);
      var keys = Object.keys(catalog), html = '<option value="">Choose a public place</option>';
      ["Fishing holes", "Marine areas", "Derbies"].forEach(function (category) {
        var members = keys.filter(function (key) { return catalog[key].category === category; });
        if (!members.length) return;
        html += '<optgroup label="' + esc(category) + ' (' + members.length + ')">';
        members.forEach(function (key) {
          html += '<option value="' + esc(key) + '">' + esc(catalog[key].title) + '</option>';
        });
        html += "</optgroup>";
      });
      if (!keys.length) {
        picker.innerHTML = '<option value="">Places unavailable</option>';
        picker.disabled = true;
        if (scTitle) scTitle.textContent = "Couldn’t load places";
        if (scSummary) scSummary.textContent = "Try again when your connection is back.";
        return;
      }
      picker.innerHTML = html;
      picker.value = "";
      applySelected("");
    });

    function selected() { applySelected(picker.value); }
    picker.addEventListener("input", selected);
    picker.addEventListener("change", selected);
    window.addEventListener("pageshow", selected);
    // Recheck the current selection even after form restoration or a stale
    // displayed preview. A mismatched link must be reviewed before leaving.
    [openLocal].concat(Object.values(links)).forEach(function (a) {
      if (!a) return;
      a.addEventListener("click", function (e) {
        var before = a.getAttribute("href");
        selected();
        if (!before || before !== a.getAttribute("href")) e.preventDefault();
      });
    });

    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        var payload = buildSharePayload(catalog[picker.value]);
        if (!payload || payload.blocked || !urlPrev || urlPrev.textContent !== payload.url) {
          selected();
          if (msgEl) msgEl.textContent = "Review the selected public link before copying.";
          return;
        }
        copyText(payload.url, msgEl, "Link copied ✓");
      });
    }
  }

  function init() {
    var reportsData = null, dirData = null, activeRegion = "All", activeKind = "All";

    fetchJson("./data/dock_digest.json")
      .then(function (d) {
        renderDigest(document.getElementById("digestList"), document.getElementById("digestNote"), d);
      })
      .catch(function () {
        document.getElementById("digestList").innerHTML = '<div class="dock-empty">Notices are unavailable. Check <a class="dock-inline-link" href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW fishing rules ↗</a> directly.</div>';
      });

    fetchJson("./data/dock_reports.json")
      .then(function (d) {
        reportsData = d;
        renderReports(document.getElementById("reportsPanel"), reportsData, activeRegion);
      })
      .catch(function () {
        document.getElementById("reportsPanel").textContent = "Couldn’t load angler reports. You can still draft a report below.";
        document.getElementById("reportFilters").hidden = true;
      });

    fetchJson("./data/dock_directory.json")
      .then(function (d) {
        dirData = d;
        renderDirectory(document.getElementById("dirGrid"), dirData, activeKind);
      })
      .catch(function () {
        document.getElementById("dirGrid").textContent = "Couldn’t load community links. Please try again later.";
        document.getElementById("dirFilters").hidden = true;
      });

    wireTabs("reportFilters", "data-region", function (region) {
      activeRegion = region;
      if (reportsData) renderReports(document.getElementById("reportsPanel"), reportsData, region);
    });
    wireTabs("dirFilters", "data-kind", function (kind) {
      activeKind = kind;
      if (dirData) renderDirectory(document.getElementById("dirGrid"), dirData, kind);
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
