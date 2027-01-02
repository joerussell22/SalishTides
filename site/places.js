// SalishTides places: salt-water boat launches, fishing piers and public
// beaches in Marine Areas 9-13, from ./data/places.geojson (built by
// scripts/build_places.py from WA Ecology's Coastal Atlas public access
// inventory and WDFW Water Access Sites). Each kind is its own clustered
// source so the Layers checkboxes (data-place="launch|pier|beach") can show
// or hide it. Tapping a place opens the shared spot card from app.js.
(function () {
  "use strict";
  var KINDS = {
    launch: { label: "Launches", chip: "LAUNCH", color: "#F2994A", noun: "Boat launch", on: true },
    pier: { label: "Piers", chip: "PIER", color: "#B98CF0", noun: "Fishing pier", on: false },
    beach: { label: "Beaches", chip: "BEACH", color: "#F2D16B", noun: "Beach", on: false }
  };
  // WDFW's own Marine Area names (data/marine_areas.csv); check_mirrors.py keeps this copy.
  var AREA = { "8-2": "Ports Susan and Gardner", "9": "Admiralty Inlet", "10": "Seattle-Bremerton Area", "11": "Tacoma-Vashon Island", "12": "Hood Canal", "13": "South Puget Sound" };
  var ECY_PAGE = "https://apps.ecology.wa.gov/coastalatlas/tools/PublicAccess.aspx";
  var WDFW_PAGE = "https://wdfw.wa.gov/places-to-go/water-access-sites";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function isReconA() {
    if (window.SalishReconA && typeof window.SalishReconA.isOn === "function") return !!window.SalishReconA.isOn();
    return !!window.__ST_RECON_A;
  }
  var KNOWN_PORTS = [
    "Westport", "Neah Bay", "Ilwaco", "La Push", "Sekiu", "Port Angeles", "Port Townsend",
    "Edmonds", "Shilshole", "Seattle", "Everett", "Anacortes", "Bellingham", "Tacoma",
    "Point Defiance", "Gig Harbor", "Olympia", "Hoodsport", "Des Moines", "Bremerton",
    "Kingston", "Mukilteo", "Poulsbo", "Port Orchard", "Bainbridge", "Vashon", "Quilcene"
  ];
  function guidesLinkHTML(p, d) {
    var hay = [p && p.name, p && p.owner, d && d.name, d && d.operator].filter(Boolean).join(" ").toLowerCase();
    var hit = "";
    for (var i = 0; i < KNOWN_PORTS.length; i++) {
      if (hay.indexOf(KNOWN_PORTS[i].toLowerCase()) >= 0) { hit = KNOWN_PORTS[i]; break; }
    }
    if (!hit) {
      var area = (d && d.marine_area) || (p && p.marine_area) || "";
      if (area) hit = "Marine Area " + area;
    }
    if (!hit) return "";
    return '<a href="./charters.html?port=' + encodeURIComponent(hit) + '">Guides &amp; charters from here</a>';
  }

  // Card styling lives here so app.css stays untouched by this feature.
  var css = document.createElement("style");
  css.textContent = [
    ".chip.launch{background:#F2994A}.chip.pier{background:#B98CF0}.chip.beach{background:#F2D16B}",
    ".pl-facts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0 10px}",
    ".pl-fact{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08)}",
    ".pl-fact svg{flex:none;width:22px;height:22px}",
    ".pl-fact span{display:flex;flex-direction:column;font-size:12px;color:var(--muted);line-height:1.25}",
    ".pl-fact b{color:var(--text);font-size:14px;font-weight:650}",
    ".pl-fact.unk b{color:var(--muted);font-weight:500}",
    ".pl-links{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 4px}",
    ".pl-links a{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:var(--text);font-weight:600;font-size:14px;text-decoration:none}",
    ".pl-links a.go{background:var(--teal);border-color:var(--teal);color:#0F141A}",
    ".hero .pin.pl{border-radius:50% 50% 50% 0;transform:rotate(-45deg);width:22px;height:22px;margin:-18px 0 0 -11px}",
    // Launch details (data/launch_details.json): banner, chip, tide line, facts list, photo, sources.
    ".ld-status{margin:12px 0 0;padding:10px 12px;border-radius:12px;font-size:14px;line-height:1.35;border:1px solid}",
    ".ld-status b{display:block;font-size:12px;letter-spacing:.06em;margin-bottom:2px}",
    ".ld-status small{display:block;color:var(--muted);font-size:12px;margin-top:4px}.ld-status small a{color:inherit}",
    ".ld-status.closed{background:rgba(224,90,79,.14);border-color:rgba(224,90,79,.5)}.ld-status.closed b{color:#F08A80}",
    ".ld-status.caution{background:rgba(224,168,79,.12);border-color:rgba(224,168,79,.45)}.ld-status.caution b{color:var(--ebb)}",
    ".ld-age{margin:10px 0 0;font-size:12px;line-height:1.35;color:var(--muted)}",
    ".ld-chips{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0}",
    ".ld-chip{font-size:12px;font-weight:650;padding:3px 10px;border-radius:999px;border:1px solid rgba(95,179,163,.5);color:var(--teal)}",
    ".ld-tide{margin:12px 0 0;padding:10px 12px;border-radius:12px;background:rgba(79,163,224,.1);border-left:3px solid var(--flood);font-size:14px;line-height:1.35}",
    ".ld-tide b{color:var(--text)}.ld-tide .now{display:block;margin-top:4px;color:var(--muted);font-size:14px}.ld-tide .now b{font-variant-numeric:tabular-nums}",
    ".ld-facts{display:grid;grid-template-columns:96px 1fr;gap:0 12px;margin:12px 0 4px;font-size:14px;line-height:1.35}",
    ".ld-facts dt{color:var(--muted);font-size:12px;padding:8px 0;border-top:1px solid rgba(255,255,255,.07)}",
    ".ld-facts dd{margin:0;padding:8px 0;border-top:1px solid rgba(255,255,255,.07)}",
    ".ld-facts dt:first-of-type,.ld-facts dd:first-of-type{border-top:0}",
    ".ld-sec{margin:12px 0 0;font-size:14px;line-height:1.4}.ld-sec h4{margin:0 0 4px;font-size:12px;font-weight:650;letter-spacing:.04em;color:var(--muted);text-transform:uppercase}.ld-sec p{margin:0}",
    ".ld-photo{margin:16px 0 4px}.ld-photo img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:12px;background:rgba(255,255,255,.05)}",
    ".ld-photo figcaption{margin-top:6px;font-size:12px;color:var(--muted);line-height:1.35}.ld-photo figcaption a{color:var(--teal)}",
    ".ld-src{margin:10px 0 0;font-size:12px;color:var(--muted)}.ld-src summary{cursor:pointer;min-height:32px;display:flex;align-items:center}",
    ".ld-src ul{margin:4px 0 0;padding-left:18px}.ld-src li{margin:2px 0}.ld-src a{color:var(--teal)}"
  ].join("\n");
  document.head.appendChild(css);

  // Tighter satellite picture than the current-station card: about 2.4 x 1.2 km.
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var k = 1 / Math.cos(lat * Math.PI / 180), hw = 1200 * k, hh = 600 * k;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }
  function hero(lat, lon, kind, title) {
    var k = KINDS[kind];
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin pl" aria-hidden="true" style="background:' + k.color + '"></span>' +
      '<div class="title"><span class="chip ' + kind + '">' + k.chip + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  var ICON = {
    lanes: '<path d="M3 19 21 9v10Z" fill="none" stroke="#F2994A" stroke-width="2" stroke-linejoin="round"/><path d="M12 14v5M16.5 11.5V19" stroke="#F2994A" stroke-width="2"/>',
    fee: '<rect x="3" y="6" width="18" height="12" rx="3" fill="none" stroke="#9FD3C7" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#9FD3C7"/>',
    parking: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="#4FA3E0" stroke-width="2"/><path d="M9.5 17V7h3.5a3 3 0 0 1 0 6H9.5" fill="none" stroke="#4FA3E0" stroke-width="2"/>',
    restrooms: '<circle cx="8" cy="5" r="2" fill="#AEB9C5"/><circle cx="16" cy="5" r="2" fill="#AEB9C5"/><path d="M6 9h4v12H6zM13 21l1.2-12h3.6L19 21z" fill="#AEB9C5"/>',
    ada: '<circle cx="12" cy="4" r="2" fill="#5FB3A3"/><path d="M12 7v6h5l2 6M9 10a6 6 0 1 0 7 8" fill="none" stroke="#5FB3A3" stroke-width="2" stroke-linecap="round"/>',
    owner: '<path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6" fill="none" stroke="#E8EDF2" stroke-width="2" stroke-linejoin="round"/>'
  };
  function fact(icon, label, value) {
    var known = value != null && value !== "";
    return '<div class="pl-fact' + (known ? "" : " unk") + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[icon] + "</svg><span>" +
      esc(label) + "<b>" + esc(known ? value : "Not listed") + "</b></span></div>";
  }

  // Nearest same-basin NOAA tide station within 15 nm via canonical window.SalishTide.
  var MAX_TIDE_NM = 15;
  function nearestLocalTide(lat, lon, marineArea, t) {
    if (window.SalishTide && window.SalishTide.at) {
      return window.SalishTide.at(lat, lon, { marineArea: marineArea, maxNm: MAX_TIDE_NM, timeMs: t });
    }
    return null;
  }
  function noaaTideSource(info) {
    if (!info || !info.id) return null;
    return {
      title: "NOAA CO-OPS tide predictions — " + info.name + " (" + info.id + ")",
      url: info.sourceUrl || ("https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + encodeURIComponent(info.id))
    };
  }
  function localTideLine(info) {
    if (!info) return "";
    if (window.SalishTide && window.SalishTide.formatCompact) return window.SalishTide.formatCompact(info);
    return "Tide · " + info.name + (info.h != null ? " " + ft(info.h) : "");
  }

  function isYes(v) { return /^yes$/i.test(String(v || "").trim()); }
  function classifyLaunchFee(dFee, pFee) {
    var s = String(dFee || "").trim();
    if (s) {
      if (/not published|verify|none listed|no (?:access|fee|access\/parking|access or parking)/i.test(s)) return "";
      if (/^(?:free\b|\$0(?:\.00)?\b|hand-carry\s+launch:\s*no\s+launch\s+permit\s+required)/i.test(s)) return "free";
      if (/^(?:\$(?!0(?:\.00)?\b)\d|fee\s+charged\b|daily\s+(?:pass|launch|or\s+annual)\b|watercraft\s+launch\s+\$|ramp:\s*\$|seattle\s+parks\s+launch\s+permit\b|truck\s*&\s*trailer\s+parking\s+\$)/i.test(s)) return "paid";
      if (/^discover\s+pass\b/i.test(s)) return "pass";
      return "";
    }
    var pf = String(pFee || "").trim();
    if (/^discover\s+pass$/i.test(pf)) return "pass";
    if (/^(?:yes\b|parking\s+fee\b)/i.test(pf)) return "paid";
    return "";
  }
  function isUncertainAccess(owner, name, extra) {
    var hay = [owner, name, extra].filter(Boolean).join(" ");
    return /\b(?:private|tribal|tribes?|marina|resort|yacht\s+club|members?\s+only|not\s+a\s+(?:public\s+)?(?:boat\s+)?ramp|no\s+(?:public\s+)?(?:boat\s+)?ramp|tidelands)\b/i.test(hay);
  }
  function hasHazardAccessRestriction(hazards) {
    return /\b(?:tribal\s+dock|not\s+a\s+(?:public\s+|trailer\s+)?(?:boat\s+)?(?:launch|ramp)|no\s+(?:public\s+|published\s+)?(?:launch|trailer)[\s-]+ramp(?:\s+details(?:\s+published|\s+found)?|\s+found|\s+mentioned)?|tenants?\s+only|operator(?:\s*\/\s*(?:details|rules(?:\s+for\s+the\s+launch)?))?\s+not\s+(?:confirmed|published)|lease\s+expired|not\s+recommended\s+for\s+trailer\s+use)\b/i.test(hazards || "");
  }
  function isLaunchRestricted(p, d) {
    return isUncertainAccess(d.operator || p.owner, d.name || p.name, [d.say, d.notes, d.surface, d.fee].filter(Boolean).join(" ")) || hasHazardAccessRestriction(d.hazards);
  }
  function launchAccessSource(p, srcs) {
    var s0 = srcs && srcs[0];
    if (s0 && safeURL(s0.url)) {
      var rec = beachRecord({ source_url: s0.url, as_of: s0.as_of || p.as_of || "" });
      if (rec) return rec;
      var t = String(s0.title || "").replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
      if (t.split(/\s+/).length > 4) {
        var pre = t.split(/\s+[–—-]\s+|:\s+/)[0].trim();
        if (pre && pre.split(/\s+/).length <= 4) t = pre;
        else t = t.split(/\s+/).slice(0, 4).join(" ");
      }
      return { title: t || "Site record", url: safeURL(s0.url), as_of: s0.as_of || p.as_of || "" };
    }
    return beachRecord(p);
  }

  // Ecology's Access_jurisdiction is stored as owner. It does not establish access.
  function beachRecord(p) {
    var url = safeURL(p.source_url), u, title = "", regional = false;
    try { u = new URL(url); } catch (_) { return null; }
    if (u.hostname === "gis.ecology.wa.gov") title = "Ecology inventory";
    else if (u.hostname === "geodataservices.wdfw.wa.gov") title = "WDFW inventory";
    else if (u.hostname === "wdfw.wa.gov" && u.pathname.indexOf("/fishing/locations/marine-areas/") === 0) {
      title = "WDFW area guide";
      regional = true;
    } else if (u.hostname === "wdfw.wa.gov" && u.pathname.indexOf("/places-to-go/water-access-sites/") === 0) title = "WDFW site page";
    else if (u.hostname === "parks.wa.gov") title = "WA State Parks page";
    else if (u.hostname === "www.seattle.gov") title = "Seattle park page";
    else if (u.hostname === "snohomishcountywa.gov") title = "County park page";
    if (!title) return null;
    return { title: title, url: url, as_of: p.as_of || "", regional: regional };
  }
  function beachStatus(record) {
    if (!record) return "Public access unknown — no site record listed.";
    return record.regional
      ? "Public access unknown — area guide only; verify entry before visiting."
      : "Public access unknown — verify entry before visiting.";
  }
  function beachMeta(p) {
    return p.owner ? "Listed jurisdiction: " + p.owner : "Jurisdiction unknown";
  }

  // A park point does not identify a harvest parcel or a DOH closure zone.
  // Use the park's own record, never a nearby point or a substring match.
  var DOSE_PARK = "https://parks.wa.gov/find-parks/state-parks/dosewallips-state-park";
  var WDFW_BEACH = "https://wdfw.wa.gov/places-to-go/shellfish-beaches";
  var DOH_BEACH = "https://doh.wa.gov/community-and-environment/shellfish/beach-closures";
  function dosewallips(p) {
    return p.kind === "beach" && p.name === "Dosewallips State Park" && p.source_url === DOSE_PARK;
  }
  // Dec 28 snapshot of WDFW beach 270200 and both Parks pages linked below.
  // Pacific midnight cutoffs. A planning date cannot revive an expired notice.
  var DOSE_CHECKED = Date.parse("2026-12-28T00:00:00-08:00");
  var DOSE_DAY_USE = Date.parse("2027-03-01T00:00:00-08:00");
  var DOSE_CAMP = Date.parse("2027-04-01T00:00:00-07:00");
  var DOSE_NOTICE = Date.parse("2027-06-01T00:00:00-07:00");
  var DOSE_SEASON = Date.parse("2028-01-01T00:00:00-08:00");
  function doseNotes(t) {
    var now = Date.now();
    function valid(until) {
      return now >= DOSE_CHECKED && now < until && Number.isFinite(t) && t >= DOSE_CHECKED && t < until;
    }
    var checked = "Checked Dec 28, 2026. ";
    return {
      season: valid(DOSE_SEASON) ? checked + "No clam or mussel harvest in 2027. South of the marked boundary, shellfish harvest is closed year-round. Elsewhere, oyster season runs year-round. Check emergency rules and WA DOH before harvest." :
        "Verify current species rules, southern boundary and health closures before harvest.",
      park: (valid(DOSE_NOTICE) ? checked +
        (valid(DOSE_DAY_USE) ? "Winter hours 8 am–5 pm. Day-use area closed through Feb 28, 2027. " : "") +
        (valid(DOSE_CAMP) ? "Some campsites closed through Mar 31, 2027. " : "") +
        "Winter notice ends June 1, 2027. " : "") + "Check hours and access before travel."
    };
  }
  function viewedTime() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  // An open card can span midnight without a planner event. Cap the timeout
  // below the browser's signed 32-bit limit, and stop once the card is gone.
  var doseTimer;
  function watchDose() {
    if (doseTimer != null) return;
    var now = Date.now();
    var next = [DOSE_DAY_USE, DOSE_CAMP, DOSE_NOTICE, DOSE_SEASON].find(function (t) { return t > now; });
    if (next && typeof window.setTimeout === "function") doseTimer = window.setTimeout(function () {
      doseTimer = null;
      refreshDose();
    }, Math.min(next - now, 24 * 86400000));
  }
  function refreshDose() {
    var els = document.querySelectorAll("[data-dose-note]");
    if (!els.length) return;
    var notes = doseNotes(viewedTime());
    watchDose();
    els.forEach(function (el) {
      var text = notes[el.getAttribute("data-dose-note")];
      if (el.textContent !== text) el.textContent = text;
    });
  }
  window.addEventListener("pageshow", refreshDose);
  document.addEventListener("visibilitychange", refreshDose);
  if (window.SalishTime) window.SalishTime.onChange(refreshDose);
  // Show only contiguous, below-zero NOAA samples, never inferred crossing times.
  function minusTide(info, t) {
    var rows = info && !info.stale && info.st && info.st.status === "ok" && info.st.series_ft;
    var times = [];
    if (Array.isArray(rows)) {
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i], ms = Date.parse(row && row[0]);
        if (ms < t) continue;
        if (!Number.isFinite(ms) || ms > t + 24 * 3600000) break;
        if (!Number.isFinite(row[1]) || row[1] >= 0) {
          if (times.length) break;
          continue;
        }
        var prev = times[times.length - 1];
        if (prev && (ms <= prev || ms - prev > 30 * 60000)) break;
        times.push(ms);
      }
    }
    if (!times.length) return "Minus tide unverified. Check local NOAA predictions.";
    function stamp(ms) {
      return new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    }
    return info.name + " · NOAA samples below 0 ft MLLW · " + stamp(times[0]) +
      (times.length > 1 ? " – " + stamp(times[times.length - 1]) : "") + " PT";
  }
  var WAC_PRESERVE = "https://app.leg.wa.gov/WAC/default.aspx?cite=220-305-080";
  var WAC_CLAM = "https://app.leg.wa.gov/WAC/default.aspx?cite=220-330-110";
  function seattlePreserve(p) {
    var name = String((p && p.name) || "");
    if (/^Golden Gardens\b/i.test(name) || /\(Golden Gardens\)/i.test(name)) {
      return {
        title: "Marine preserve",
        text: "Golden Gardens is a Seattle Marine Preserve (WAC 220-305-080): closed to removing any intertidal organisms (hook-and-line finfish only per WDFW rules); public tidelands closed year-round to clam and mussel harvest (WAC 220-330-110).",
        sources: [
          { title: "WAC 220-305-080 (Seattle Marine Preserves)", url: WAC_PRESERVE },
          { title: "WAC 220-330-110 (Clams & mussels closed areas)", url: WAC_CLAM }
        ]
      };
    }
    if (/^Alki Beach\b/i.test(name)) {
      return {
        title: "Intertidal & shellfish closure",
        text: "Alki public tidelands are closed year-round to clam and mussel harvest (WAC 220-330-110); nearby Seattle Marine Preserves (WAC 220-305-080) close intertidal areas to removing any organisms (hook-and-line finfish only per WDFW rules).",
        sources: [
          { title: "WAC 220-330-110 (Clams & mussels closed areas)", url: WAC_CLAM },
          { title: "WAC 220-305-080 (Seattle Marine Preserves)", url: WAC_PRESERVE }
        ]
      };
    }
    return null;
  }
  function beachChecks(p, tide, t) {
    var notes = dosewallips(p) ? doseNotes(t) : null;
    if (notes) watchDose();
    var preserve = seattlePreserve(p);
    var preserveHtml = preserve ? '<p>' + link(preserve.sources[0].url, preserve.title) + " · " + esc(preserve.text) + "</p>" : "";
    var season = notes ? link(WDFW_BEACH + "/270200", "WDFW beach 270200") +
      ' · <span data-dose-note="season">' + esc(notes.season) + '</span>' :
      link(WDFW_BEACH, "Find this beach at WDFW") + " · Check the species and season.";
    var park = notes ? '<p>' + link(DOSE_PARK, "State Parks") + " · " +
      link("https://parks.wa.gov/find-activities/winter-schedule", "Winter schedule") +
      ' · <span data-dose-note="park">' + esc(notes.park) + '</span></p>' : "";
    return '<div class="rb-slot rb-beach-checks">' + preserveHtml + '<p>' + season + '</p><p>' + link(DOH_BEACH, "WA DOH") +
      ' · <span data-rb-biotoxin>Biotoxin status unknown. Check WA DOH today.</span></p>' +
      park + '<p data-rb-minus-tide>' + esc(minusTide(tide, t)) + '</p></div>';
  }

  function placeReconSpec(p, lng, lat) {
    var det = p.kind === "launch" ? detailFor(p.name, lat, lng) : null;
    if (det) return launchReconSpec(p, det, lng, lat);
    var k = KINDS[p.kind] || KINDS.launch;
    var area = p.marine_area ? "MA " + p.marine_area : "";
    var beach = p.kind === "beach";
    var pierUncertain = p.kind === "pier" && isUncertainAccess(p.owner, p.name, "");
    var srcUrl = safeURL(p.source_url), infoUrl = safeURL(p.info_url);
    var wdfw = /wdfw\.wa\.gov/.test(srcUrl);
    var record = beach
      ? beachRecord(p)
      : (pierUncertain
        ? (beachRecord(p) || (srcUrl ? { title: wdfw ? "WDFW site page" : "WA Ecology inventory", url: srcUrl, as_of: p.as_of || "", regional: false } : { title: "Site record", url: "", as_of: p.as_of || "", regional: false }))
        : null);
    var meta = [area, (beach || pierUncertain) ? beachMeta(p) : p.owner || (!area ? k.noun : "")].filter(Boolean).join(" · ");
    var T = window.SalishTime, nowMs = T ? T.now() : Date.now();
    var nowLines = [];
    // Hood Canal is outside the current tide station coverage, even when
    // Ecology supplies no marine area. Never borrow a Puget Sound station.
    var tInfo = dosewallips(p) ? null : nearestLocalTide(lat, lng, p.marine_area, nowMs);
    var tLine = localTideLine(tInfo);
    if (tLine) nowLines.push(tLine);
    var answer, tone = "";
    if (p.kind === "launch") {
      answer = "Check launch status before going";
      tone = "warn";
    } else if (pierUncertain) {
      answer = "Public access unknown — verify entry before visiting.";
      tone = "warn";
    } else if (p.kind === "pier") {
      answer = [p.squid ? "WDFW squid pier" : "Shore fishing pier", isYes(p.parking) ? "parking" : "", isYes(p.ada) ? "accessible" : ""].filter(Boolean).join(" · ");
      tone = "active";
    } else {
      answer = beachStatus(record);
      tone = "warn";
    }
    var facilities = [];
    if (p.owner) facilities.push({ k: (beach || pierUncertain) ? "Listed jurisdiction" : "Operator", v: p.owner });
    if (p.kind !== "launch" && (beach || p.fee)) facilities.push({ k: (beach || pierUncertain) ? "Recorded fee" : "Fee", v: p.fee || "Unknown" });
    if (p.parking) facilities.push({ k: "Parking", v: p.parking });
    if (p.restrooms) facilities.push({ k: "Restrooms", v: p.restrooms });
    if (p.ada) facilities.push({ k: "Accessible", v: p.ada });
    var preserve = seattlePreserve(p);
    var banner = null;
    if (p.kind === "launch") {
      banner = preserve ? { title: preserve.title, text: preserve.text } : { title: "Check before you go", text: "Verify current launch status before you go." };
    } else if (!beach && preserve) {
      banner = { title: preserve.title, text: preserve.text };
    }
    var srcs = [];
    if (beach) {
      if (record) srcs.push(record);
      if (infoUrl && infoUrl !== srcUrl) srcs.push({ title: "Additional reference", url: infoUrl });
    } else {
      srcs.push({ title: wdfw ? "WDFW Water Access Sites" : "WA Ecology Coastal Atlas public access inventory", url: srcUrl || (wdfw ? WDFW_PAGE : ECY_PAGE), as_of: p.as_of || "" });
      if (infoUrl && infoUrl !== srcUrl) srcs.push({ title: "Site operator page", url: infoUrl });
    }
    if (preserve) {
      preserve.sources.forEach(function (ps) {
        if (!srcs.some(function (s) { return s && safeURL(s.url) === ps.url; })) srcs.push(ps);
      });
    }
    var tSrc = noaaTideSource(tInfo);
    if (tSrc) srcs.push(tSrc);
    // FISH & USE: only show sourced per-place species data; hide slot if none (never invent generic tips).
    var fishSpec = !beach && Array.isArray(p.species) && p.species.length
      ? { species: p.species.map(function (sp) { return typeof sp === "string" ? { label: sp } : sp; }) }
      : null;
    return {
      id: p.kind + ":" + p.name,
      accessSource: record,
      accessUnknown: beach || pierUncertain,
      demoteDirections: p.kind === "launch", // No matching launch record yet. Never suggest going.
      kind: p.kind,
      beachChecks: beach ? beachChecks(p, tInfo, nowMs) : "",
      kindLabel: k.chip,
      name: p.name,
      lat: lat,
      lon: lng,
      marineArea: p.marine_area || "",
      heroUrl: heroURL(lat, lng),
      meta: meta,
      answer: answer,
      answerTone: tone,
      nowLines: nowLines,
      fish: fishSpec,
      recon: null,
      when: {
        passBadge: "",
        banner: banner,
        facilities: facilities
      },
      sources: srcs
    };
  }

  function launchReconSpec(p, d, lng, lat) {
    var lanes = d.lanes != null ? String(d.lanes) : p.ramp_lanes || "";
    var area = d.marine_area || p.marine_area || "";
    var meta = [area ? "MA " + area : "", d.hand_carry_only ? "Hand-carry" : (lanes ? lanes + (lanes === "1" ? " lane" : " lanes") : "Boat launch"), d.operator || p.owner || ""].filter(Boolean).join(" · ");
    var stale = detailsAreStale();
    var age = dataAgeText(d.as_of || DETAILS_META.generated_utc);
    var T = window.SalishTime, nowMs = T ? T.now() : Date.now();
    var lim = typeof d.low_tide_limit_ft === "number" ? d.low_tide_limit_ft : null;
    var tInfo = nearestLocalTide(lat, lng, area, nowMs);
    var nowLines = [];
    var hasHeight = !!(tInfo && !tInfo.unknown && !tInfo.stale && Number.isFinite(tInfo.h));
    if (lim != null && hasHeight) {
      var ok = tInfo.h >= lim;
      nowLines.push({ text: "Tide · " + tInfo.name + " " + ft(tInfo.h) + " · " + (ok ? "above" : "below") + " " + ft(lim) + " limit", tone: ok ? "active" : "warn" });
    } else if (tInfo) {
      nowLines.push(localTideLine(tInfo));
    }
    var restricted = isLaunchRestricted(p, d);
    var answer, tone = "";
    var feeClass = classifyLaunchFee(d.fee, p.fee);
    if (d.status === "closed") {
      answer = "Closed — " + (d.say ? String(d.say).split(".")[0].slice(0, 44) : "check operator");
      tone = "closed";
    } else if (restricted) {
      answer = "Access restricted or unverified — verify entry before launching.";
      tone = "warn";
    } else if (!stale && lim != null && hasHeight) {
      answer = (tInfo.h >= lim ? "Above " : "Below ") + ft(lim) + " low-tide limit";
      tone = tInfo.h >= lim ? "active" : "warn";
    } else if (d.status === "caution" || stale) {
      answer = "Check status before launching";
      tone = "warn";
    } else if (lim != null && !hasHeight) {
      answer = "No verified tide height. Check the launch limit before going.";
      tone = "warn";
    } else {
      var feePart = feeClass === "free" ? "free launch" : feeClass === "paid" ? "fee required" : feeClass === "pass" ? "Discover Pass" : "";
      var extraPart = (d.boarding_float && !/^no\b/i.test(d.boarding_float)) ? "boarding float"
        : (d.fuel_nearby && /^yes\b/i.test(d.fuel_nearby) ? "fuel nearby" : (isYes(d.parking || p.parking) ? "parking" : ""));
      answer = [d.hand_carry_only ? "Hand-carry launch" : "Boat launch", feePart, extraPart].filter(Boolean).join(" · ");
      tone = "active";
    }
    var banner = null;
    if (d.status === "closed") {
      banner = { closed: true, title: "Closed", text: d.say || "Boat launch closed." };
    } else if (d.status === "caution") {
      banner = { title: "Check before you go", text: d.say || "Check current launch status." };
    } else if (stale) {
      banner = { title: "Check before you go", text: "Verify current launch status before you go" + (age ? " (" + age + ")" : "") + "." };
    }
    var preserveL = seattlePreserve(p);
    var reconFacts = [];
    if (d.low_tide) reconFacts.push({ k: "Low tide", v: d.low_tide });
    if (d.hazards) reconFacts.push({ k: "Caution", v: d.hazards });
    if (preserveL) {
      if (!banner) banner = { title: preserveL.title, text: preserveL.text };
      else reconFacts.push({ k: "Caution", v: preserveL.text });
    }
    if (d.boarding_float) reconFacts.push({ k: "Float", v: d.boarding_float });
    var reconA = isReconA();
    var offUrl = reconA ? safeURL(d.official_url) : "";
    var adaVal = d.ada || p.ada;
    var facilities = [
      ["Operator", d.operator || p.owner],
      reconA ? ["Address", d.address] : null,
      ["Ramp", [lanes ? lanes + (lanes === "1" ? " lane" : " lanes") : "", d.surface].filter(Boolean).join(" · ")],
      ["Fee", d.fee || p.fee],
      ["Payment", d.payment],
      ["Parking", d.parking || p.parking],
      ["Hours", d.hours],
      ["Restrooms", d.restrooms || p.restrooms],
      reconA ? ["Accessible", adaVal] : null,
      ["Fuel nearby", d.fuel_nearby]
    ].filter(function (r) { return r && r[1] != null && r[1] !== ""; }).map(function (r) { return { k: r[0], v: r[1] }; });
    var srcs = (d.sources || []).map(function (s) { return s ? Object.assign({}, s) : null; }).filter(Boolean);
    var ph = d.photo && safeURL(d.photo.url) ? d.photo : null;
    if (ph) {
      var phUrl = safeURL(ph.page_url) || ph.url;
      var phTitle = "Photo: " + (ph.author || "Wikimedia Commons") + (ph.license ? " (" + ph.license + ")" : "");
      var existingPh = srcs.filter(function (s) { return s && safeURL(s.url) === phUrl; })[0];
      if (existingPh) {
        existingPh.title = phTitle;
      } else {
        srcs.push({ title: phTitle, url: phUrl });
      }
    }
    if (offUrl && !srcs.some(function (s) { return s && safeURL(s.url) === offUrl; })) {
      srcs.push({ title: (d.operator || p.owner || d.name) + " (Official site)", url: offUrl });
    }
    if (d.source && d.source.url && !srcs.some(function (s) { return s && safeURL(s.url) === safeURL(d.source.url); })) {
      srcs.push(d.source);
    }
    var tSrcL = noaaTideSource(tInfo);
    if (tSrcL && !srcs.some(function (s) { return s && safeURL(s.url) === safeURL(tSrcL.url); })) {
      srcs.push(tSrcL);
    }
    if (preserveL) {
      preserveL.sources.forEach(function (ps) {
        if (!srcs.some(function (s) { return s && safeURL(s.url) === ps.url; })) srcs.push(ps);
      });
    }
    var accessUnknown = !!(restricted && d.status !== "closed");
    var demoteDirections = stale || d.status === "closed" || !!(d.status === "caution" && /road.*closed|launch.*closed/i.test(d.say || ""));
    var spec = {
      id: "launch:" + (d.id || p.name),
      accessSource: accessUnknown ? launchAccessSource(p, srcs) : null,
      accessUnknown: accessUnknown,
      demoteDirections: demoteDirections,
      kind: "launch",
      kindLabel: "LAUNCH",
      name: p.name,
      lat: lat,
      lon: lng,
      marineArea: area,
      heroUrl: heroURL(lat, lng),
      meta: meta,
      answer: answer,
      answerTone: tone,
      nowLines: nowLines,
      fish: d.nearby_fishing ? { lines: [{ k: "Nearby water", v: d.nearby_fishing }], foldLabel: "Nearby fishing" } : null,
      recon: (lim != null || reconFacts.length || ph) ? {
        plate: lim != null ? { mode: "ramp", limitFt: lim, tideFt: hasHeight ? tInfo.h : null, station: tInfo ? tInfo.name : "" } : null,
        facts: reconFacts.slice(0, 3),
        photo: ph ? {
          url: ph.url,
          page_url: safeURL(ph.page_url) || "",
          alt: ph.caption_note || "Photo of " + d.name,
          caption: ph.caption_note,
          caption_note: ph.caption_note || "",
          author: ph.author,
          license: ph.license,
          capture_date: ph.capture_date || "",
          distance_m: ph.distance_m != null ? ph.distance_m : null,
          superseded_by_rebuild: !!ph.superseded_by_rebuild
        } : null
      } : null,
      when: {
        passBadge: (!stale && feeClass === "free" && !restricted && d.status !== "closed")
          ? (d.hand_carry_only ? "Hand-carry free" : "Free")
          : (!stale && feeClass === "pass" && d.status !== "closed" ? "Discover Pass" : ""),
        banner: banner,
        facilities: facilities
      },
      sources: srcs
    };
    if (reconA) {
      if (d.address) spec.address = d.address;
      if (adaVal) spec.ada = adaVal;
      if (offUrl) {
        spec.officialUrl = offUrl;
        spec.when.links = [{ label: "Official site", url: offUrl }];
      }
    }
    return spec;
  }

  // Search can know a feature before the launch inventory is ready. Update
  // only that instance of the brief. Opening the card again would reset its
  // camera, scroll and focus and could override a newer selection.
  var launchExpiry;
  var activeLaunchRefresh = null;
  var detailsReload = null;
  var detailsReloadGen = 0;
  var detailsReconnectPending = false;
  function clearLaunchRefresh() {
    if (launchExpiry) { window.clearTimeout(launchExpiry); launchExpiry = null; }
    activeLaunchRefresh = null;
  }
  function cardOpenForLaunch(card, expectedOpenSeq) {
    if (!card || card.hidden || card.isConnected === false) return false;
    var state = card.getAttribute ? card.getAttribute("data-card-state") : "";
    if (state) {
      if (state !== "opening" && state !== "open") return false;
      if (expectedOpenSeq && card.getAttribute("data-card-open-seq") !== expectedOpenSeq) return false;
      return true;
    }
    return !document.body || !document.body.classList || document.body.classList.contains("card-open");
  }
  function reloadLaunchDetails() {
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) {
      detailsReloadGen++;
      detailsReload = null;
      if (typeof activeLaunchRefresh === "function") activeLaunchRefresh();
      return Promise.resolve(null);
    }
    if (!activeLaunchRefresh && DETAILS_META.missing) return Promise.resolve(null);
    if (detailsReload) return detailsReload;
    var gen = ++detailsReloadGen;
    var req = typeof fetch === "function"
      ? fetch("./data/launch_details.json", { cache: "no-store" }).then(function (r) {
          if (!r || !r.ok || r.redirected) throw new Error("HTTP " + (r ? r.status : 0));
          if (r.headers && r.headers.get && r.headers.get("x-st-from-cache") === "1") throw new Error("cached");
          return r.json();
        })
      : getJSON("./data/launch_details.json");
    detailsReload = req.then(function (doc) {
      if (gen !== detailsReloadGen) return null;
      DETAILS_META.fromCache = !!(doc && doc.__fromCache);
      indexDetails(doc);
      if (placesFC && allFeatures.length) {
        allFeatures.forEach(function (f) {
          if (f && f.properties && f.properties.kind === "launch" && f.geometry && f.geometry.coordinates) {
            var c = f.geometry.coordinates, d = detailFor(f.properties.name, c[1], c[0]);
            f.properties.closed = !!(d && d.status === "closed");
          }
        });
        if (mounted.launch && window.SalishMap && window.SalishMap.getSource) {
          var source = window.SalishMap.getSource("pl-launch");
          if (source) source.setData({ type: "FeatureCollection", features: allFeatures.filter(function (f) { return f.properties.kind === "launch"; }) });
        }
      }
      detailsReload = null;
      if (typeof activeLaunchRefresh === "function") activeLaunchRefresh();
      return doc;
    }).catch(function () {
      if (gen !== detailsReloadGen) return null;
      DETAILS_META.fromCache = true;
      detailsReload = null;
      if (typeof activeLaunchRefresh === "function") activeLaunchRefresh();
      return null;
    });
    return detailsReload;
  }
  function onLaunchReconnect() {
    if (detailsReconnectPending) return;
    detailsReconnectPending = true;
    Promise.resolve().then(function () { detailsReconnectPending = false; });
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) {
      detailsReloadGen++;
      detailsReload = null;
      if (typeof activeLaunchRefresh === "function") activeLaunchRefresh();
      return;
    }
    if (activeLaunchRefresh || !DETAILS_META.missing) reloadLaunchDetails();
  }
  window.addEventListener("online", onLaunchReconnect);
  window.addEventListener("salish:online", onLaunchReconnect);
  window.addEventListener("pageshow", onLaunchReconnect);
  window.addEventListener("salish:card", clearLaunchRefresh);
  window.addEventListener("salish:card-close", clearLaunchRefresh);
  window.addEventListener("offline", function () {
    detailsReloadGen++;
    detailsReload = null;
    if (typeof activeLaunchRefresh === "function") activeLaunchRefresh();
  });
  document.addEventListener("visibilitychange", function () {
    var visible = document.visibilityState ? document.visibilityState === "visible" : !document.hidden;
    if (visible) onLaunchReconnect();
  });
  function updateLaunchWhenReady(p, lng, lat) {
    var card = document.getElementById("card");
    var shown = card && card.querySelector('[data-recon-brief="launch"]');
    if (!shown) return;
    var openSeq = card && card.getAttribute ? (card.getAttribute("data-card-open-seq") || "") : "";
    var hadDetail = !!detailFor(p.name, lat, lng);
    clearLaunchRefresh();
    function scheduleExpiry() {
      if (launchExpiry) { window.clearTimeout(launchExpiry); launchExpiry = null; }
      if (!detailsAreStale()) launchExpiry = window.setTimeout(refresh, Math.min(STALE_MS, DETAILS_META.expires - Date.now()));
    }
    function refresh() {
      if (!shown.isConnected || !cardOpenForLaunch(card, openSeq) || card.querySelector("[data-recon-brief]") !== shown) {
        if (activeLaunchRefresh === refresh) clearLaunchRefresh();
        return;
      }
      var det = detailFor(p.name, lat, lng);
      if (!det && !hadDetail) return;
      hadDetail = !!det;
      var spec = placeReconSpec(p, lng, lat);
      var active = shown.contains(document.activeElement) ? document.activeElement : null;
      var template = document.createElement("template");
      template.innerHTML = window.SalishRecon.render(spec);
      var next = template.content.firstElementChild;
      // mountCardChrome keeps one wired Close control outside the brief.
      next.querySelectorAll(".x").forEach(function (el) { el.remove(); });
      var scroll = card.querySelector(".card-scroll"), top = scroll && scroll.scrollTop;
      var expanded = Array.from(shown.querySelectorAll("details[open] > summary"), function (el) { return el.textContent; });
      next.querySelectorAll("details > summary").forEach(function (el) {
        if (expanded.indexOf(el.textContent) !== -1) el.parentNode.open = true;
      });
      var weather = shown.querySelector && shown.querySelector("[data-rb-alerts]");
      if (weather) {
        var now = next.querySelector('[data-slot="now"]');
        if (now) now.parentNode.insertBefore(weather, now);
      }
      shown.replaceWith(next);
      shown = next;
      shown._tideSite = { p: p, lng: lng, lat: lat, openSeq: openSeq };
      window.SalishRecon.wire(card, spec);
      if (active) {
        var same = Array.from(next.querySelectorAll("a,button,summary")).find(function (el) {
          return active.href ? el.href === active.href : el.tagName === active.tagName && el.textContent === active.textContent;
        });
        var focus = same || card.querySelector(".x");
        if (focus) focus.focus({ preventScroll: true });
      }
      if (scroll) scroll.scrollTop = top;
      scheduleExpiry();
    }
    activeLaunchRefresh = refresh;
    if (!placesFC || DETAILS_META.missing) loadPlaces().then(refresh);
    else if (hadDetail) scheduleExpiry();
  }
  function placePublicId(p) {
    return p.kind + ":" + p.name;
  }
  function openPlace(p, lng, lat, openCard, preserveCamera) {
    cancelLookup();
    // Use the place inventory key, not the detail feed's coordinate-based ID.
    var pAccess = p.kind === "launch" ? ["boat", "crab"] : p.kind === "pier" ? ["shore", "crab"] : p.kind === "beach" ? ["shore", "clam"] : null;
    var opts = {
      ref: { kind: "place", id: placePublicId(p) },
      placeCtx: { kind: "place", id: placePublicId(p), water: "salt", access: pAccess },
      preserveCamera: preserveCamera === true
    };
    if (window.SalishRecon) {
      window.SalishRecon.open(placeReconSpec(p, lng, lat), [lng, lat], opts);
      var card = document.getElementById("card");
      var brief = card && card.querySelector("[data-recon-brief]");
      var openSeq = card && card.getAttribute ? (card.getAttribute("data-card-open-seq") || "") : "";
      if (brief) brief._tideSite = { p: p, lng: lng, lat: lat, openSeq: openSeq };
      if (p.kind === "launch") updateLaunchWhenReady(p, lng, lat);
    } else {
      openCard(placeCard(p, lng, lat), [lng, lat], opts);
    }
  }
  function placeCard(p, lng, lat) {
    if (window.SalishRecon) return window.SalishRecon.render(placeReconSpec(p, lng, lat));
    if (p.kind === "launch") {
      var k0 = KINDS.launch;
      var age0 = dataAgeText(DETAILS_META.generated_utc || p.as_of);
      var preserveL0 = seattlePreserve(p);
      return hero(lat, lng, "launch", p.name) +
        '<div class="body"><div class="big">Boat launch</div>' +
        '<div class="ld-status caution" role="status"><b>CHECK BEFORE YOU GO</b>Launch status is unavailable from this copy, so it is not shown as open.' +
        (age0 ? "<small>Data age: " + esc(age0) + "</small>" : "") + "</div>" +
        (preserveL0 ? '<div class="ld-status caution" role="status"><b>' + esc(preserveL0.title) + "</b>" + esc(preserveL0.text) + "</div>" : "") +
        '<p class="ld-age">Check WDFW and WA DOH before you leave.</p>' +
        '<div class="pl-links"><a href="https://www.google.com/maps/dir/?api=1&destination=' + lat.toFixed(6) + "," + lng.toFixed(6) + '" target="_blank" rel="noopener noreferrer">Directions ↗</a>' + guidesLinkHTML(p, null) + '</div>' +
        '<p class="src">' + esc(k0.noun) + (p.as_of ? ", inventory read " + esc(p.as_of) : "") + ".</p></div>";
    }
    var k = KINDS[p.kind];
    var big = k.noun + (p.ramp_lanes ? " · " + p.ramp_lanes + (p.ramp_lanes === "1" ? " ramp" : " ramps") : "");
    var maTag = p.marine_area
      ? (window.SalishTap && window.SalishTap.placeTagHTML
        ? window.SalishTap.placeTagHTML("Marine Area " + p.marine_area + (AREA[p.marine_area] ? " (" + AREA[p.marine_area] + ")" : ""), { marine_area: p.marine_area })
        : esc("Marine Area " + p.marine_area + (AREA[p.marine_area] ? ", " + AREA[p.marine_area] : "")))
      : "";
    var beach = p.kind === "beach", pierUncertain = p.kind === "pier" && isUncertainAccess(p.owner, p.name, ""), record = beach ? beachRecord(p) : null;
    if (beach) big = beachStatus(record);
    else if (pierUncertain) big = "Public access unknown — verify entry before visiting.";
    var subHtml = [maTag, (beach || pierUncertain) ? esc(beachMeta(p)) : p.owner ? esc(p.owner) : ""].filter(Boolean).join(" · ");
    var facts = (p.kind === "launch" ? fact("lanes", "Ramps", p.ramp_lanes) : fact("owner", (beach || pierUncertain) ? "Listed jurisdiction" : "Run by", p.owner)) +
      fact("fee", (beach || pierUncertain) ? "Recorded fee" : "Fee", p.fee || (beach ? "Unknown" : "")) + fact("parking", "Parking", p.parking) + fact("restrooms", "Restrooms", p.restrooms) +
      (p.kind === "launch" ? fact("owner", "Run by", p.owner) : "") + fact("ada", "Accessible", p.ada);
    var src = safeURL(p.source_url), info = safeURL(p.info_url);
    var wdfw = /wdfw\.wa\.gov/.test(src);
    var maRules = !beach && p.marine_area && window.SalishTap && window.SalishTap.wdfwRuleUrl ? window.SalishTap.wdfwRuleUrl(p.marine_area) : "";
    var demoteDir = beach || pierUncertain;
    var links = '<a' + (demoteDir ? "" : ' class="go"') + ' href="https://www.google.com/maps/dir/?api=1&destination=' + lat.toFixed(6) + "," + lng.toFixed(6) + '" target="_blank" rel="noopener noreferrer">Directions ↗</a>' +
      (maRules ? '<a href="' + esc(maRules) + '" target="_blank" rel="noopener noreferrer">WDFW MA ' + esc(p.marine_area) + " rules ↗</a>" : "") +
      (info ? '<a href="' + esc(info) + '" target="_blank" rel="noopener noreferrer">More info ↗</a>' : "") +
      '<a href="' + (wdfw ? WDFW_PAGE : ECY_PAGE) + '" target="_blank" rel="noopener noreferrer">' + (wdfw ? "WDFW access sites ↗" : "Ecology beach finder ↗") + "</a>";
    // Safety floor: never say a beach is open or safe for harvest from this inventory copy.
    var beachSafe = p.kind === "beach"
      ? '<p class="ld-age" role="status">Harvest status is not shown from this copy' + (p.as_of ? " (read " + esc(p.as_of) + ")" : "") +
        ". Check WDFW and WA DOH before you leave.</p>"
      : "";
    var preserveCard = !beach && seattlePreserve(p);
    var preserveBanner = preserveCard
      ? '<div class="ld-status caution" role="status"><b>' + esc(preserveCard.title) + "</b>" + esc(preserveCard.text) + "</div>"
      : "";
    return hero(lat, lng, p.kind, p.name) +
      '<div class="body"><div class="big">' + esc(big) + "</div>" + (subHtml ? '<div class="sub">' + subHtml + "</div>" : "") +
      beachSafe + preserveBanner + (beach ? beachChecks(p, null, viewedTime()) + '<div class="sp" hidden></div><div class="cr-strip" hidden></div>' : "") +
      '<div class="pl-facts">' + facts + "</div>" + '<div class="pl-links">' + links + "</div>" +
      '<p class="src">' + (beach ? (record ? esc(record.title) : "Beach record") : wdfw ? "WDFW Water Access Sites" : "Washington State Department of Ecology, Coastal Atlas public access inventory") +
      (p.as_of ? ", read " + esc(p.as_of) : "") + ". Check posted rules and hours on site. Picture: USGS imagery." +
      (src ? ' <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">Source record ↗</a>' : "") + "</p></div>";
  }

  // ---- Launch details (site/data/launch_details.json, scripts/build_launch_details.py) ----
  var DETAILS = {}; // name -> [record]
  var DETAILS_META = { generated_utc: "", expires: NaN, missing: true };
  var STALE_MS = 36 * 3600000;
  function detailsAreStale() {
    // A tab can outlive a feed. The trip planner's date never changes its lifetime.
    return DETAILS_META.missing || navigator.onLine === false || DETAILS_META.fromCache ||
      !isFinite(DETAILS_META.expires) || Date.now() >= DETAILS_META.expires;
  }
  function dataAgeText(iso) {
    if (!iso) return "";
    var t = Date.parse(iso);
    if (!isFinite(t)) return String(iso);
    var day = new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" });
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(t) :
      new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    return day + " " + clock + " PT";
  }
  function indexDetails(doc) {
    DETAILS = {};
    DETAILS_META.generated_utc = (doc && doc.generated_utc) || "";
    DETAILS_META.missing = !(doc && doc.launches);
    DETAILS_META.expires = Date.parse(DETAILS_META.generated_utc) + STALE_MS;
    var L = (doc && doc.launches) || {};
    Object.keys(L).forEach(function (id) { var d = L[id]; d.id = id; (DETAILS[d.name] = DETAILS[d.name] || []).push(d); });
  }
  function metres(lat1, lon1, lat2, lon2) {
    var k = Math.PI / 180, x = (lon2 - lon1) * k * Math.cos((lat1 + lat2) / 2 * k);
    return Math.sqrt(x * x + Math.pow((lat2 - lat1) * k, 2)) * 6371000;
  }
  function detailFor(name, lat, lon) {
    return (DETAILS[name] || []).filter(function (d) { return metres(lat, lon, d.lat, d.lon) <= 100; })[0] || null;
  }

  function ft(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + " ft MLLW"; }
  function tideNowHTML(limit, lat, lon, area) {
    var T = window.SalishTime, t = T ? T.now() : Date.now();
    var info = isFinite(lat) && isFinite(lon) ? nearestLocalTide(lat, lon, area, t) : null;
    if (!info) return "";
    var when = !T || T.live() ? "Tide now " : "Tide at viewed time ";
    var station = " (" + esc(info.name) + " tide station" + (info.stale && info.asOf ? ", saved " + esc(info.asOf) : "") + ")";
    // Above or below the launch limit is NOAA's own height to say. Where NOAA publishes none at the moment (a station
    // with high and low times only, or a series that has run out) the line says what the tide is doing instead: it
    // used to read a height of 0.0 ft out of nothing, and call it below the limit.
    if (info.h == null) {
      var turn = window.SalishTide && window.SalishTide.turn ? window.SalishTide.turn(info) : "";
      return when + "<b>no height from NOAA at the moment</b>" + (turn ? " — " + esc(turn) : "") + station;
    }
    return when + "<b>" + ft(info.h) + "</b> — " + (info.h >= limit ? "above" : "below") + " the launch limit" + station;
  }
  function refreshTide() {
    // Recompute only the time-dependent content of the open Recon card.
    // Keep the wired actions, wind, advisory host and biotoxin status in place.
    var card = document.getElementById("card");
    var cardState = card && card.getAttribute ? card.getAttribute("data-card-state") : "";
    var cardLive = card && !card.hidden && card.isConnected !== false &&
      (!cardState || cardState === "opening" || cardState === "open");
    var brief = cardLive && card.querySelector("[data-recon-brief]");
    var site = brief && brief._tideSite;
    if (site && site.openSeq && cardState && card.getAttribute("data-card-open-seq") !== site.openSeq) site = null;
    if (site && window.SalishRecon) {
      var template = document.createElement("template");
      template.innerHTML = window.SalishRecon.render(placeReconSpec(site.p, site.lng, site.lat));
      var next = template.content.firstElementChild;
      ["[data-rb-answer]", ".rb-plate", "[data-rb-minus-tide]"].forEach(function (selector) {
        var before = brief.querySelector(selector), after = next.querySelector(selector);
        if (before && after) before.replaceWith(after);
      });
      var list = brief.querySelector("[data-rb-now]"), nextList = next.querySelector("[data-rb-now]");
      if (list && nextList) {
        var wind = list.querySelector("[data-rb-wind]");
        if (wind) nextList.appendChild(wind);
        list.replaceWith(nextList);
        nextList.parentNode.hidden = !nextList.children.length;
      }
    }
    document.querySelectorAll(".ld-tide[data-limit] .now").forEach(function (el) {
      var hostCard = el.closest && el.closest("#card");
      if (hostCard) {
        var hs = hostCard.getAttribute ? hostCard.getAttribute("data-card-state") : "";
        if (hostCard.hidden || (hs && hs !== "opening" && hs !== "open")) return;
      }
      var p = el.parentNode;
      var html = tideNowHTML(+p.getAttribute("data-limit"), +p.getAttribute("data-lat"), +p.getAttribute("data-lon"), p.getAttribute("data-area") || "");
      el.innerHTML = html; el.hidden = !html;
    });
  }
  window.addEventListener("salish:predictions", refreshTide);
  if (window.SalishTime) window.SalishTime.onChange(refreshTide);

  // A photo that fails to load falls back cleanly (CLS=0 inside fixed box when Recon-A is active).
  document.addEventListener("error", function (e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains("ld-img")) return;
    var mediaBox = t.closest ? t.closest(".rb-a-media") : null;
    var fig = (t.closest ? t.closest("figure") : null) || t.parentNode;
    if (mediaBox || isReconA()) {
      var box = mediaBox || fig;
      if (mediaBox && mediaBox.setAttribute) mediaBox.setAttribute("data-media-state", "fallback");
      if (fig && fig !== mediaBox && fig.setAttribute) fig.setAttribute("data-media-state", "fallback");
      t.hidden = true;
      if (t.setAttribute) t.setAttribute("aria-hidden", "true");
      if (box) {
        var existing = box.querySelector ? box.querySelector(".rb-a-media-fallback, [data-media-fallback]") : null;
        if (existing) {
          existing.hidden = false;
        } else if (document.createElement) {
          var fb = document.createElement("div");
          fb.className = "rb-a-media-fallback";
          if (fb.setAttribute) {
            fb.setAttribute("data-media-fallback", "1");
            fb.setAttribute("role", "note");
          }
          fb.textContent = "Reference photo unavailable";
          if (t.parentNode === box && box.insertBefore) box.insertBefore(fb, t);
          else if (box.appendChild) box.appendChild(fb);
        }
      }
      return;
    }
    if (t.parentNode) t.parentNode.hidden = true;
  }, true);
  function link(u, text) { u = safeURL(u); var s = String(text == null ? "" : text); return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(s) + (s.indexOf("↗") >= 0 ? "" : " ↗") + "</a>" : esc(s); }
  function launchCard(p, d, lng, lat) {
    var lanes = d.lanes != null ? String(d.lanes) : p.ramp_lanes || "";
    var big = d.hand_carry_only ? "Hand-carry launch" : "Boat launch" + (lanes ? " · " + lanes + (lanes === "1" ? " lane" : " lanes") : "");
    var area = d.marine_area || p.marine_area;
    var subHtml = area
      ? (window.SalishTap && window.SalishTap.placeTagHTML
        ? window.SalishTap.placeTagHTML("Marine Area " + area + (AREA[area] ? " (" + AREA[area] + ")" : ""), { marine_area: area })
        : esc("Marine Area " + area + (AREA[area] ? ", " + AREA[area] : "")))
      : ""; // operator is in the facts list
    var h = "";
    var stale = detailsAreStale();
    var age = dataAgeText(d.as_of || DETAILS_META.generated_utc);
    // Fail closed: a cached "open" never renders as open. Closures stay closed.
    if (d.status === "closed") {
      h += '<div class="ld-status closed" role="status"><b>CLOSED</b>' + esc(d.say || "Boat launch closed") +
        (d.source ? "<small>" + link(d.source.url, d.source.title) + (age ? ", as of " + esc(age) : "") + "</small>" : (age ? "<small>as of " + esc(age) + "</small>" : "")) + "</div>";
    } else if (d.status === "caution" || stale || d.status !== "closed") {
      if (d.status === "caution") {
        h += '<div class="ld-status caution" role="status"><b>CHECK BEFORE YOU GO</b>' + esc(d.say) +
          (d.source ? "<small>" + link(d.source.url, d.source.title) + (age ? ", as of " + esc(age) : "") + "</small>" : (age ? "<small>as of " + esc(age) + "</small>" : "")) + "</div>";
      } else if (stale) {
        h += '<div class="ld-status caution" role="status"><b>CHECK BEFORE YOU GO</b>Launch status from this copy is not confirmed as open.' +
          (age ? "<small>Data age: " + esc(age) + "</small>" : "") + "</div>";
      }
    }
    if (age) h += '<p class="ld-age">Launch notes as of ' + esc(age) + ". Check WDFW and WA DOH before you leave.</p>";
    else h += '<p class="ld-age">Check WDFW and WA DOH before you leave.</p>';
    var preserveLC = seattlePreserve(p);
    if (preserveLC) h += '<div class="ld-status caution" role="status"><b>' + esc(preserveLC.title) + "</b>" + esc(preserveLC.text) + "</div>";
    if (d.hand_carry_only) h += '<div class="ld-chips"><span class="ld-chip">Hand-carry only</span></div>';
    if (d.low_tide) {
      var lim = typeof d.low_tide_limit_ft === "number" ? d.low_tide_limit_ft : null, now = lim != null ? tideNowHTML(lim, lat, lng, area) : "";
      h += '<div class="ld-tide"' + (lim != null ? ' data-limit="' + lim + '" data-lat="' + lat + '" data-lon="' + lng + '" data-area="' + esc(area || "") + '"' : "") + "><b>Low tide:</b> " + esc(d.low_tide) +
        (lim != null ? '<span class="now"' + (now ? "" : " hidden") + ">" + now + "</span>" : "") + "</div>";
    }
    function eco(v) { return v ? v + " (Ecology inventory)" : ""; } // fallback to the older Coastal Atlas yes/no
    var rows = [["Operator", d.operator || p.owner], ["Ramp", [lanes ? lanes + (lanes === "1" ? " lane" : " lanes") : "", d.surface].filter(Boolean).join(" · ")], ["Boarding float", d.boarding_float],
      ["Fee", d.fee || eco(p.fee)], ["How to pay", d.payment], ["Parking", d.parking || eco(p.parking)], ["Hours", d.hours], ["Restrooms", d.restrooms || eco(p.restrooms)], ["Fuel nearby", d.fuel_nearby]]
      .filter(function (r) { return r[1] != null && r[1] !== ""; });
    if (rows.length) h += '<dl class="ld-facts">' + rows.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>";
    if (d.hazards) h += '<div class="ld-sec"><h4>Know before you go</h4><p>' + esc(d.hazards) + "</p></div>";
    if (d.nearby_fishing) h += '<div class="ld-sec"><h4>Nearby fishing</h4><p>' + esc(d.nearby_fishing) + "</p></div>";
    var ph = d.photo;
    if (ph && safeURL(ph.url)) {
      h += '<figure class="ld-photo"><img class="ld-img" src="' + esc(ph.url) + '" alt="' + esc(ph.caption_note || "Photo of " + d.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
        "<figcaption>" + (ph.caption_note ? esc(ph.caption_note) + ". " : "") + "Photo: " + esc(ph.author) + ", " + link(ph.page_url, ph.license) + "</figcaption></figure>";
    }
    var off = safeURL(d.official_url);
    var maRulesL = area && window.SalishTap && window.SalishTap.wdfwRuleUrl ? window.SalishTap.wdfwRuleUrl(area) : "";
    var demoteDirL = stale || d.status === "closed" || isLaunchRestricted(p, d) || (d.status === "caution" && /road.*closed|launch.*closed/i.test(d.say || ""));
    h += '<div class="pl-links"><a' + (demoteDirL ? "" : ' class="go"') + ' href="https://www.google.com/maps/dir/?api=1&destination=' + lat.toFixed(6) + "," + lng.toFixed(6) + '" target="_blank" rel="noopener noreferrer">Directions ↗</a>' +
      (maRulesL ? '<a href="' + esc(maRulesL) + '" target="_blank" rel="noopener noreferrer">WDFW MA ' + esc(area) + " rules ↗</a>" : "") +
      (off ? '<a href="' + esc(off) + '" target="_blank" rel="noopener noreferrer">Official page ↗</a>' : "") + guidesLinkHTML(p, d) + "</div>";
    if (d.sources && d.sources.length) {
      var tagOf = window.SalishRecon && window.SalishRecon.sourceTag;
      h += '<details class="ld-src"><summary>Sources (' + d.sources.length + ")</summary><ul>" + d.sources.map(function (s) {
        var tag = tagOf ? tagOf(s) : "";
        return "<li>" + link(s.url, s.title) + (tag ? " <small>(" + esc(tag) + (s.as_of ? " · read " + esc(s.as_of) : "") + ")</small>" : (s.as_of ? ", read " + esc(s.as_of) : "")) + "</li>";
      }).join("") + "</ul></details>";
    }
    return hero(lat, lng, "launch", p.name) + '<div class="body"><div class="big">' + esc(big) + "</div>" + (subHtml ? '<div class="sub">' + subHtml + "</div>" : "") + h +
      '<p class="src">Researched from the sources listed; check posted rules and conditions on site. Picture above: USGS imagery.</p></div>';
  }

  var tapLayers = window.SalishTapLayers = window.SalishTapLayers || [];
  var placesP = null, placesFC = null, mounted = {};

  // Strictly lazy: zero fetch() and zero map.addSource() for Launches/Piers/Beaches until toggled ON.
  function getJSON(u) {
    if (window.fetchOnce) return window.fetchOnce(u);
    return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function loadPlaces() {
    if (placesFC && !DETAILS_META.missing) return Promise.resolve(placesFC);
    if (placesP) return placesP;
    var details = getJSON("./data/launch_details.json")
      .then(function (d) { DETAILS_META.fromCache = !!(d && d.__fromCache); return d; })
      .catch(function () { return null; });
    placesP = Promise.all([placesFC || getJSON("./data/places.geojson"), details])
      .then(function (res) {
        var fc = res[0];
        allFeatures = (fc && fc.features) || [];
        indexDetails(res[1]);
        fc.features.forEach(function (f) { // closed launches get the muted marker; stale "open" is never treated as open
          var c = f.geometry.coordinates, d = f.properties.kind === "launch" ? detailFor(f.properties.name, c[1], c[0]) : null;
          if (d && d.status === "closed") f.properties.closed = true;
        });
        // Retain the place inventory across an outage. Retry only the failed
        // details on a later pick, sharing the request across rapid selections.
        if (DETAILS_META.missing) placesP = null;
        else if (placesFC && mounted.launch) {
          var source = window.SalishMap.getSource("pl-launch");
          if (source) source.setData({ type: "FeatureCollection", features: allFeatures.filter(function (f) { return f.properties.kind === "launch"; }) });
        }
        placesFC = fc;
        return fc;
      })
      .catch(function () { placesP = null; return null; });
    return placesP;
  }

  var placeLayers = ["-cl", "-cn", "-hit", "-pt", "-st-dot", "-lab"];
  function setKindVisible(map, kind, on) {
    var id = "pl-" + kind;
    function show(vis) {
      placeLayers.forEach(function (s) {
        if (map.getLayer(id + s)) map.setLayoutProperty(id + s, "visibility", vis);
      });
    }
    if (!on) {
      if (mounted[kind]) show("none");
      return;
    }
    loadPlaces().then(function (fc) {
      if (!fc) return;
      if (!mounted[kind]) addKind(map, kind, fc);
      var box = document.querySelector('input[data-place="' + kind + '"]');
      show((!box || box.checked) ? "visible" : "none");
    });
  }

  function isLight() { return document.documentElement.dataset.theme === "light"; }
  function applyPlaceLabelTheme(map) {
    if (!map) return;
    var light = isLight();
    Object.keys(KINDS).forEach(function (kind) {
      var lid = "pl-" + kind + "-lab";
      if (!map.getLayer(lid)) return;
      map.setPaintProperty(lid, "text-color", light ? "#102030" : "#F1F5F9");
      map.setPaintProperty(lid, "text-halo-color", light ? "rgba(248,250,252,.94)" : "rgba(11,14,19,.92)");
    });
  }

  function setup(map, openCard) {
    // One pick across all three sources. Separate delegated layer handlers can
    // open two cards and start a cluster zoom from the very same tap.
    var accessHits = Object.keys(KINDS).map(function (kind) { return "pl-" + kind + "-hit"; });
    var priorityHits = ["hs-hit", "hs-sub-hit", "hs-cl", "st-hit", "bd-hit"];
    var pick = 0;
    function supersede() { pick++; }
    window.addEventListener("salish:card", supersede);
    window.addEventListener("salish:card-close", supersede);
    window.addEventListener("salish:activity", function (e) { if (!(e && e.detail && e.detail.place)) supersede(); });
    window.addEventListener("popstate", supersede);
    window.addEventListener("pointerdown", supersede, true);
    window.addEventListener("keydown", function (e) { if (e.key === "Escape") supersede(); }, true);
    map.on("click", function (e) {
      var request = ++pick;
      var target = e.originalEvent && e.originalEvent.target;
      if (e.defaultPrevented || (target && target.closest && target.closest(".maplibregl-marker, .maplibregl-ctrl"))) return;
      var layers = accessHits.concat(priorityHits).filter(function (id) {
        return map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
      });
      if (!layers.some(function (id) { return accessHits.indexOf(id) >= 0; })) return;
      var hits = map.queryRenderedFeatures(e.point, { layers: layers });
      var best = null, distance = Infinity;
      for (var i = 0; i < hits.length; i++) {
        var f = hits[i];
        if (priorityHits.indexOf(f.layer.id) >= 0) return;
        var pt = map.project(f.geometry.coordinates);
        var d = Math.hypot(pt.x - e.point.x, pt.y - e.point.y);
        if (d < distance) { best = f; distance = d; }
      }
      if (!best) return;
      var c = best.geometry.coordinates;
      if (best.properties.cluster_id == null) {
        openPlace(best.properties, c[0], c[1], openCard);
        return;
      }
      var src = map.getSource(best.layer.source), layer = best.layer.id;
      Promise.resolve(src.getClusterExpansionZoom(best.properties.cluster_id)).then(function (z) {
        if (request !== pick || !map.getLayer(layer) || map.getLayoutProperty(layer, "visibility") === "none") return;
        map.easeTo({ center: c, zoom: Math.min(z + 0.3, 16), duration: 450 });
      }).catch(function () {});
    });
    Object.keys(KINDS).forEach(function (kind) {
      var box = document.querySelector('input[data-place="' + kind + '"]');
      if (box) {
        if (box.checked) setKindVisible(map, kind, true);
        box.addEventListener("change", function () { setKindVisible(map, kind, box.checked); });
      }
    });
  }

  function addKind(map, kind, fc) {
    if (mounted[kind] || map.getSource("pl-" + kind)) return;
    mounted[kind] = true;
    var id = "pl-" + kind;
    var vis = "visible";
    var surface = isLight() ? "#F8F3E6" : "#0A1A17";
    var closed = ["==", ["get", "closed"], true];
    map.addSource(id, {
      type: "geojson", cluster: true, clusterRadius: 40, clusterMaxZoom: 8,
      data: { type: "FeatureCollection", features: fc.features.filter(function (f) { return f.properties.kind === kind; }) },
      attribution: "Places: WA Dept. of Ecology Coastal Atlas, WDFW"
    });
    map.addLayer({ id: id + "-cl", type: "circle", source: id, filter: ["has", "point_count"], layout: { visibility: vis },
      paint: { "circle-color": isLight() ? "#5B6B65" : "#244740", "circle-stroke-color": surface, "circle-stroke-width": 1,
        "circle-radius": ["step", ["get", "point_count"], 8, 10, 10, 100, 12] } });
    map.addLayer({ id: id + "-cn", type: "symbol", source: id, filter: ["has", "point_count"],
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-padding": 1 },
      paint: { "text-color": "#FFFEF6" } });
    // Both clusters and individual access dots retain a 40px touch target.
    map.addLayer({ id: id + "-hit", type: "circle", source: id, layout: { visibility: vis },
      paint: { "circle-radius": 20, "circle-color": "#000", "circle-opacity": 0.01 } });
    if (!map.getLayer(id + "-st-dot")) {
      map.addLayer({ id: id + "-st-dot", type: "circle", source: id, filter: ["!", ["has", "point_count"]],
        layout: { visibility: vis },
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 2, 13, 3],
          "circle-color": isLight() ? "#5B6B65" : "#8FA39E", "circle-opacity": ["case", closed, 0, 0.95],
          "circle-stroke-color": surface, "circle-stroke-width": 1 } });
    }
    // The old pin layer now marks closures only. Preserve the explicit status
    // in the label and card so it never depends on a color difference.
    map.addLayer({ id: id + "-pt", type: "symbol", source: id, filter: closed,
      layout: { visibility: vis, "text-field": "×", "text-font": ["Noto Sans Bold"], "text-size": 16,
        "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "icon-opacity": 0, "text-color": "#783528", "text-halo-color": "#F8F3E6", "text-halo-width": 1.5 } });
    // Readable launch/pier/beach names at close zoom (z11.5+), strictly non-overlapping.
    map.addLayer({ id: id + "-lab", type: "symbol", source: id, minzoom: 11.5, filter: ["!", ["has", "point_count"]],
      layout: { visibility: vis, "text-field": ["case", closed, ["concat", "Closed · ", ["get", "name"]], ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": 12,
        "text-anchor": "top", "text-offset": [0, 0.75], "text-max-width": 9, "text-padding": 6, "text-allow-overlap": false },
      paint: { "text-color": isLight() ? "#102030" : "#F1F5F9", "text-halo-color": isLight() ? "rgba(248,250,252,.94)" : "rgba(11,14,19,.92)", "text-halo-width": 1.6 } });
    tapLayers.push(id + "-hit");
    map.on("mouseenter", id + "-hit", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id + "-hit", function () { map.getCanvas().style.cursor = ""; });
  }

  var allFeatures = [];
  function start() {
    if (window.SalishMap && window.SalishOpenCard) {
      setup(window.SalishMap, window.SalishOpenCard);
      window.addEventListener("salish:theme", function () { applyPlaceLabelTheme(window.SalishMap); });
    }
  }
  function findFirst(kind) {
    return allFeatures.filter(function (x) { return x && x.properties && x.properties.kind === kind; })[0] || null;
  }
  function findByName(sub) {
    var q = String(sub || "").toLowerCase();
    return allFeatures.filter(function (x) { return x && x.properties && String(x.properties.name || "").toLowerCase().indexOf(q) >= 0; })[0] || null;
  }
  function findById(id) {
    var matches = allFeatures.filter(function (f) { return f && f.properties && placePublicId(f.properties) === id; });
    return matches.length === 1 ? matches[0] : null;
  }
  function openFound(f, wanted, preserveCamera) {
    if (wanted && !wanted()) return null;
    if (!f || !window.SalishOpenCard) return null;
    var c = f.geometry.coordinates;
    openPlace(f.properties, c[0], c[1], window.SalishOpenCard, !!(preserveCamera || wanted));
    return f.properties.name;
  }
  // A lookup can be waiting on the same inventory. A new
  // lookup, manual pick, or unrelated card supersedes that request.
  var pendingLookup = null;
  function cancelLookup() { pendingLookup = null; }
  window.addEventListener("salish:card", cancelLookup);
  window.addEventListener("salish:card-close", cancelLookup);
  window.addEventListener("salish:activity", function (e) { if (!(e && e.detail && e.detail.place)) cancelLookup(); });
  window.addEventListener("popstate", cancelLookup);
  window.addEventListener("pagehide", cancelLookup);
  window.addEventListener("pointerdown", cancelLookup, true);
  window.addEventListener("keydown", function (e) { if (e.key === "Escape") cancelLookup(); }, true);
  function lookup(find, key, wanted, preserveCamera) {
    if (allFeatures.length) return openFound(find(key), wanted, preserveCamera);
    var request = pendingLookup = {};
    return loadPlaces().then(function () {
      if (pendingLookup !== request) return null;
      cancelLookup();
      return openFound(find(key), wanted, preserveCamera);
    });
  }
  window.SalishPlaces = {
    openById: function (id, preserveCamera) { return Promise.resolve(lookup(findById, id, null, preserveCamera === true)); },
    openFirst: function (kind) { return lookup(findFirst, kind); },
    openByName: function (sub) { return lookup(findByName, sub); },
    openFeature: function (f) { return openFound(f); },
    classifyLaunchFee: classifyLaunchFee
  };
  try { window.dispatchEvent(new CustomEvent("salish:places-ready")); } catch (e) {}
  function afterMapPaint() {
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
    else start();
  }
  if (window.SalishReady) afterMapPaint();
  else window.addEventListener("salish:ready", afterMapPaint, { once: true });
  if (window.SalishCardState) window.SalishCardState.restore("place", function (id, wanted) {
    lookup(findById, id, wanted);
  });
})();
