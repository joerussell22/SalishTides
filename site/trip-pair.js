// A trip is an explicit bookmark of a public place and a time, never a copy
// of a Recon card, its coordinates, the current conditions or a private pin.
(function (root) {
  "use strict";
  const key = "st_trip_pair_v1";
  const zone = "America/Los_Angeles";
  const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const lessons = { salt: "First light on the pier", coast: "Where the Strait bends", rivers: "The seam below the stone", lakes: "A lake in layers" };
  const slots = ["primary", "backup"];
  const feeds = { hole: "hotspots.json", water: "waters.json", place: "places.geojson" };
  const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  const agencyHosts = new Set(["www.cityofmlt.com", "gis.ecology.wa.gov", "wdfw.wa.gov",
    "geodataservices.wdfw.wa.gov", "parks.wa.gov", "snohomishcountywa.gov", "www.seattle.gov"]);

  function dayPT(ms) {
    const parts = {};
    dateParts.formatToParts(ms).forEach(part => { parts[part.type] = part.value; });
    return [parts.year, parts.month, parts.day].join("-");
  }
  function validDay(day) {
    return typeof day === "string" && /^20\d\d-\d\d-\d\d$/.test(day) &&
      Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  }
  function validTime(ms) {
    return Number.isSafeInteger(ms) && ms >= Date.UTC(2000, 0) && ms < Date.UTC(2100, 0);
  }
  function parseDateQueryLocal(search) {
    const intent = (root && root.SalishMapIntent) || (typeof globalThis !== "undefined" ? globalThis.SalishMapIntent : null);
    if (intent && typeof intent.parseDateQuery === "function") {
      try { return intent.parseDateQuery(search); } catch (_) {}
    }
    if (!search || typeof search !== "string" || typeof URLSearchParams !== "function") return { state: "absent", date: null };
    let q;
    try { q = new URLSearchParams(search); } catch (_) { return { state: "absent", date: null }; }
    const hasDate = q.has("date");
    const hasUnverified = q.getAll("date_status").some(v => typeof v === "string" && v.trim().toLowerCase() === "unverified");
    if (!hasDate) {
      return hasUnverified ? { state: "unverified", reason: "invalid_date", date: null } : { state: "absent", date: null };
    }
    const allDates = q.getAll("date");
    if (allDates.length !== 1) return { state: "unverified", reason: "invalid_date", date: null };
    const rawDate = allDates[0];
    if (rawDate === "") return { state: "unverified", reason: "missing_date", date: null };
    if (hasUnverified || !validDay(rawDate)) return { state: "unverified", reason: "invalid_date", date: null };
    const m = months[Number(rawDate.slice(5, 7)) - 1];
    const allMonths = q.getAll("month");
    if (allMonths.length > 1 || (allMonths.length === 1 && String(allMonths[0] || "").trim().toLowerCase() !== m)) {
      return { state: "unverified", reason: "invalid_date", date: null };
    }
    return { state: "valid", date: rawDate, month: m };
  }
  function timing(plan, scrub, clock, now) {
    // The chart clock owns the selection. A cached slider snapshot may predate Back or Live.
    const target = clock ? (clock.live() ? null : clock.now()) :
      scrub && !scrub.isNow ? scrub.targetMs : null;
    const selected = validTime(target) ? target : null;
    const p = plan && typeof plan === "object" ? plan : {};
    const urlDate = parseDateQueryLocal(root && root.location && typeof root.location.search === "string" ? root.location.search : "");
    const planConflict = p.date != null && validDay(p.date) && p.month != null && p.month !== "" &&
      (!months.includes(p.month) || p.month !== months[Number(p.date.slice(5, 7)) - 1]);
    if (p.dateStatus === "unverified" || (p.date != null && !validDay(p.date)) || planConflict || urlDate.state === "unverified") {
      return { day: null, month: null, forecast: selected, dateStatus: "unverified" };
    }
    const day = validDay(p.date) ? p.date : selected ? dayPT(selected) : null;
    // A month-only plan has no chosen calendar day.
    const month = !day && months.includes(p.month) ? p.month : null;
    return { day: day || (month ? null : dayPT(now)), month, forecast: selected };
  }
  // Keep the chart selection separate from item.access, the verified entry address.
  // Legacy saves have no filters. An explicit "all" still overrides later preferences.
  const filterKeys = ["activity", "water", "access"];
  function filters(value) {
    if (!value) return null;
    const a = value.activity || value.mode;
    const activity = ["all", "rivers", "shore", "boat", "crab", "clam"].includes(a) ? a : null;
    const water = ["fresh", "salt"].includes(value.water) ? value.water : null;
    const method = value.access || (a === "pier" ? "shore" : activity);
    const access = ["shore", "boat"].includes(method) ? method : null;
    if (!activity && !water && !access) return null;
    const result = { activity: water === "fresh" ? "rivers" : access || activity || "all" };
    if (water) result.water = water;
    if (access) result.access = access;
    return result;
  }
  function selectionLabel(choice) {
    const water = choice.water === "fresh" || choice.activity === "rivers" ? "Fresh water" :
      choice.water === "salt" ? "Salt water" : "Any water";
    const access = { shore: "Shore", boat: "Boat", crab: "Crab", clam: "Clam" };
    return water + " · " + (access[choice.access || choice.activity] || "All access");
  }
  function when(item) {
    const day = item.day ? dayFormat.format(new Date(item.day + "T12:00:00Z")) :
      item.month[0].toUpperCase() + item.month.slice(1) + " · Day not chosen";
    if (!item.forecast) return day + (item.day ? " · Pacific time" : "");
    const otherDay = dayPT(item.forecast) !== item.day ? dayFormat.format(item.forecast) + ", " : "";
    return day + " · Forecast selection " + otherDay + timeFormat.format(item.forecast);
  }
  function safe(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 130 && value === value.trim() &&
      !/(?:[<>\u0000-\u001f]|waypoint|\b(?:wp|private|gps|latitude|longitude)\b|[+-]?\d+\.\d+\s*[,/ ]\s*[+-]?\d+\.\d+)/i.test(value);
  }
  function agencyLink(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password && !url.port && agencyHosts.has(url.hostname)) return url.href;
    } catch (_) {}
    return "";
  }
  function publicKey(kind, id) {
    return safe(id) && id.length <= 120 && !/(?:^|[^a-z])(?:wp|private|pin|gps|lat|lon|lng)(?:[^a-z]|$)/i.test(id) &&
      (kind === "place" ? /^(?:launch|pier|beach):[\p{L}\p{M}0-9:_./ ()\[\]'’ ,&#-]+$/u.test(id)
      : (kind === "water" || kind === "hole") && /^[a-z0-9][a-z0-9_-]*$/i.test(id));
  }

  // Resolve only against the matching public inventory. Launch details can
  // use a coordinate-bearing internal key, so always use the inventory name.
  function resolve(ref, data) {
    if (!ref || ref.private || ref.public === false || !publicKey(ref.kind, ref.id)) return null;
    const { kind, id } = ref;
    let rows;
    if (kind === "water") rows = data.waters.filter(w => w.id === id);
    if (kind === "hole") {
      rows = data.spots.flatMap(s => [s].concat((s.sub_holes || []).map(sh => ({
        ...sh,
        marine_area: sh.marine_area ?? s.marine_area,
        sub_area_id: sh.sub_area_id ?? s.sub_area_id
      })))).filter(s => s.spot_id === id);
    }
    if (kind === "place") rows = data.features.map(f => f.properties).filter(p => p.kind + ":" + p.name === id);
    if (rows.length !== 1) return null;
    const row = rows[0];
    if (!safe(row.name) || row.private || row.public === false) return null;
    const spot = { kind, id, name: row.name };
    if (kind === "hole") {
      const u = row.sub_area_id || (row.marine_area ? "ma:" + String(row.marine_area).trim().toLowerCase() : "");
      if (/^ma:(?:(?:2|8)-[12]|1[0-3]|[1-9])(?:\/[a-z0-9-]+)?$/.test(u)) spot.unit = u;
    } else if (kind === "water") {
      const point = row.accessPoint;
      if (point && point.type === "address" && safe(point.name) && safe(point.address) && point.source && agencyLink(point.source.url)) {
        spot.access = { name: point.name, address: point.address, source: agencyLink(point.source.url) };
      }
    } else if (kind === "place") {
      const pu = row.sub_area_id || (row.marine_area ? "ma:" + String(row.marine_area).trim().toLowerCase() : "");
      if (/^ma:(?:(?:2|8)-[12]|1[0-3]|[1-9])(?:\/[a-z0-9-]+)?$/.test(pu)) spot.unit = pu;
      if (agencyLink(row.source_url)) spot.access = { source: agencyLink(row.source_url) };
    }
    return spot;
  }
  function clean(item) {
    if (!item || item.private || item.public === false || item.dateStatus === "unverified" || !publicKey(item.kind, item.id) ||
        !safe(item.name) || typeof item.lesson !== "string" || !Object.hasOwn(lessons, item.lesson) ||
        !(validDay(item.day) || (item.day == null && months.includes(item.month))) ||
        !(item.forecast == null || validTime(item.forecast))) return null;
    const result = { kind: item.kind, id: item.id, name: item.name, lesson: item.lesson,
      day: item.day || null, month: item.day ? null : item.month, forecast: item.forecast || null };
    if (result.kind === "water") {
      if (result.lesson !== "rivers" && result.lesson !== "lakes") return null;
    } else {
      if (result.lesson !== "salt" && result.lesson !== "coast") return null;
    }
    const unitMatch = typeof item.unit === "string"
      ? /^ma:((?:2|8)-[12]|1[0-3]|[1-9])(?:\/[a-z0-9-]+)?$/.exec(item.unit)
      : null;
    if (unitMatch) {
      result.unit = item.unit;
      if (result.kind === "hole" || result.kind === "place") {
        result.lesson = /^(?:1|2(?:-[12])?|3|4|5|6|7)$/.test(unitMatch[1]) ? "coast" : "salt";
      }
    }
    const choice = filters(item.filters);
    if (choice) {
      // Reject mixed trip context (freshwater place with salt/shellfish filters or marine place with freshwater filters).
      if (result.kind === "water" && (choice.water === "salt" || choice.activity === "crab" || choice.activity === "clam")) return null;
      if ((result.kind === "hole" || result.kind === "place") && (choice.water === "fresh" || choice.activity === "rivers")) return null;
      result.filters = choice;
    }
    if (result.kind === "place" && result.id.slice(result.id.indexOf(":") + 1) !== result.name) return null;
    const access = item.access;
    if (access && agencyLink(access.source)) {
      result.access = { source: agencyLink(access.source) };
      if (item.kind === "water" && safe(access.name) && safe(access.address)) {
        result.access.name = access.name;
        result.access.address = access.address;
      }
    }
    return result;
  }
  function load(storage) {
    const data = JSON.parse(storage.getItem(key) || "{}") || {};
    return { primary: clean(data.primary), backup: clean(data.backup) };
  }
  function update(storage, slot, item) {
    if (!slots.includes(slot) || (item && !clean(item))) throw new Error("Invalid trip");
    const pair = load(storage);
    pair[slot] = clean(item);
    const written = pair.primary || pair.backup ? JSON.stringify(pair) : null;
    if (written === null) storage.removeItem(key);
    else storage.setItem(key, written);
    // A browser can silently discard writes. Do not report success until
    // both slots (or the final deletion) survive an immediate readback.
    if ((storage.getItem(key) ?? null) !== written) throw new Error("Trip storage did not persist");
    return pair;
  }
  // One public route for both slots. The trip day is independent of the
  // forecast instant, which may fall on a different Pacific calendar day.
  function tripUrl(item, lesson) {
    const trip = clean(item);
    if (!trip) return "";
    const params = new URLSearchParams();
    if (lesson) params.set("from_map", "1");
    params.set("spot", trip.kind + ":" + trip.id);
    if (trip.day) params.set("date", trip.day);
    else params.set("month", trip.month);
    if (trip.forecast != null) params.set("at", String(trip.forecast));
    if (trip.filters) for (const k of filterKeys) {
      if (trip.filters[k]) params.set(k, trip.filters[k]);
    }
    return lesson ? "./read.html?" + params + "#ch-" + trip.lesson : "./map?" + params;
  }
  function lessonUrl(item) { return tripUrl(item, true); }
  function chartUrl(item) { return tripUrl(item, false); }

  // A typed URL is not evidence of a public place. Match only the exact
  // public record and date/time our inventory-backed save action persisted.
  const routeFields = new Set(["from_map", "kind", "spot", "date", "month", "at",
    "activity", "water", "access", "mode", "area", "target", "skill", "view"]);
  function current(search, storage) {
    try {
      const params = new URLSearchParams(search);
      if (!params.has("spot") || (params.has("from_map") && params.get("from_map") !== "1")) return null;
      const seen = new Set();
      for (const [field, value] of params) {
        if (!routeFields.has(field) || !value || seen.has(field)) return null;
        seen.add(field);
      }
      const pair = load(storage || root.localStorage);
      for (const slot of slots) {
        const item = pair[slot];
        if (!item) continue;
        const rawSpot = params.get("spot"), rawKind = params.get("kind");
        const spotOk = rawKind ? (rawKind === item.kind && rawSpot === item.id) : (rawSpot === item.kind + ":" + item.id);
        if (!spotOk) continue;
        if (params.get("date") !== item.day) continue;
        if (filterKeys.some(k => params.get(k) !== (item.filters?.[k] || null))) continue;
        const month = item.day ? months[Number(item.day.slice(5, 7)) - 1] : item.month;
        if ((!item.day || params.has("month")) && params.get("month") !== month) continue;
        if (params.get("at") !== (item.forecast === null ? null : String(item.forecast))) continue;
        return item;
      }
    } catch (_) { /* A chapter still opens without browser storage. */ }
    return null;
  }
  function publicSpot(search, storage) {
    const item = current(search, storage);
    return item ? item.kind + ":" + item.id : "";
  }
  function forecastNotice(item, now = Date.now()) {
    if (item.forecast == null) return "";
    if (item.forecast <= now) return "That forecast time has passed. Choose a new time on the chart.";
    if (item.forecast > now + 36 * 3600000) return "That time is outside the chart’s 36-hour forecast window.";
    return "";
  }

  function placeContextFor(ref, data) {
    if (!ref || !data) return null;
    const { kind, id } = ref;
    if (kind === "water") {
      const w = (data.waters || []).find(x => x.id === id);
      if (!w) return null;
      const acc = Array.isArray(w.accessLeads) && w.accessLeads.length ? w.accessLeads.slice() : [];
      if (w.accessPoint && /\b(?:boat|launch|ramp)\b/i.test(String(w.accessPoint.name || "")) && !acc.includes("boat")) {
        acc.push("boat");
      }
      return { kind: "water", id, water: "fresh", access: acc.length ? acc : null };
    }
    if (kind === "hole") {
      const h = (data.spots || []).flatMap(s => [s].concat(s.sub_holes || [])).find(s => s.spot_id === id);
      if (!h) return null;
      const access = (h.vessel_class === "shore" || h.shore_access) ? ["boat", "shore"] : h.vessel_class ? ["boat"] : null;
      return { kind: "hole", id, water: "salt", access };
    }
    if (kind === "place") {
      const f = (data.features || []).find(feat => feat?.properties && feat.properties.kind + ":" + feat.properties.name === id);
      if (!f) return null;
      const p = f.properties;
      const access = p.kind === "launch" ? ["boat", "crab"] : p.kind === "pier" ? ["shore", "crab"] : p.kind === "beach" ? ["shore", "clam"] : null;
      return { kind: "place", id, water: "salt", access };
    }
    return null;
  }
  function reconcileFilters(choice, placeCtx) {
    if (!choice) return null;
    if (!placeCtx) return filters(choice);
    const intent = (root && root.SalishMapIntent) || (typeof globalThis !== "undefined" ? globalThis.SalishMapIntent : null);
    const reconciler = intent && typeof intent.reconcileContext === "function" ? intent.reconcileContext : null;
    if (reconciler) return filters(reconciler(choice, placeCtx));
    const cur = filters(choice);
    if (!cur) return null;
    const curMethod = cur.access || (["shore", "boat", "crab", "clam"].includes(cur.activity) ? cur.activity : null);
    const compat = !curMethod || (Array.isArray(placeCtx.access) && placeCtx.access.includes(curMethod));
    const water = placeCtx.water || cur.water;
    const access = compat && (curMethod === "shore" || curMethod === "boat") ? curMethod : undefined;
    const activity = water === "fresh" ? "rivers" : (compat && curMethod) ? curMethod : "all";
    const out = { activity };
    if (water) out.water = water;
    if (access) out.access = access;
    return filters(out);
  }
  function emergencyTargetFor(item) {
    if (!item) return null;
    if (item.kind === "water") return { water_id: item.id };
    if (item.kind === "place" && item.id.startsWith("pier:")) {
      const t = { unit_id: item.id };
      if (item.unit && item.unit.startsWith("ma:")) {
        if (item.unit.includes("/")) t.sub_area_id = item.unit;
        else t.marine_area_code = item.unit.slice(3);
      }
      return t;
    }
    if (item.unit && item.unit.startsWith("ma:")) {
      return item.unit.includes("/") ? { sub_area_id: item.unit } : { marine_area_code: item.unit.slice(3) };
    }
    return null;
  }
  function ruleWarning(item, feed, opts) {
    const E = (opts && opts.emergency) || (root && root.SalishEmergency) || (typeof globalThis !== "undefined" ? globalThis.SalishEmergency : null);
    if (!E || typeof E.evaluate !== "function" || !item) return null;
    if (!item.day || !validDay(item.day)) {
      return { text: "Trip day not chosen — verify current WDFW emergency rules before going.", url: E.SOURCE_URL };
    }
    const target = emergencyTargetFor(item);
    if (!target) {
      return { text: "Verify WDFW emergency rules for " + item.day + " PT before going.", url: E.SOURCE_URL };
    }
    const evalOpts = Object.assign({}, opts || {}, { targetDate: item.day });
    const res = E.evaluate(target, feed !== undefined ? feed : E.getFeed?.(), evalOpts);
    if (!res) return null;
    if (res.active && res.active.length) {
      return { text: "WDFW emergency rule active (" + item.day + " PT): " + res.active[0].title, url: res.active[0].link || E.SOURCE_URL };
    }
    if (res.scheduled && res.scheduled.length) {
      return { text: "Scheduled WDFW rule change (" + item.day + " PT): " + res.scheduled[0].title, url: res.scheduled[0].link || E.SOURCE_URL };
    }
    if (res.status === "clear" && !res.coverageWarning && res.verified === true && !(res.explicitClosures && res.explicitClosures.length)) return null;
    if (res.explicitClosures && res.explicitClosures.length) {
      const cl = res.explicitClosures[0];
      return { text: (cl.rule_text || "WDFW closure in effect") + " (" + item.day + " PT)", url: cl.source_url || res.source_url || E.SOURCE_URL };
    }
    return { text: (res.coverageWarning || res.label || E.UNVERIFIED_COPY) + " (" + item.day + " PT)", url: res.source_url || E.SOURCE_URL };
  }

  const reader = Object.freeze({ current, publicSpot, chartUrl, lessonUrl, when, forecastNotice, reconcileFilters, ruleWarning });
  if (typeof module === "object" && module.exports) module.exports = { resolve, timing, update, load, placeContextFor, ...reader };
  if (!root || !root.document) return;
  root.SalishTripPair = reader;
  const doc = root.document;
  const node = (tag, text, cls) => {
    const el = doc.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  function link(title, url) {
    const a = node("a", title);
    a.href = url;
    return a;
  }

  const cache = {};
  function catalog(kind) {
    if (!cache[kind]) cache[kind] = fetch("./data/" + feeds[kind], { credentials: "omit" })
      .then(response => {
        if (!response.ok) throw new Error("No public inventory");
        return response.json();
      }).catch(error => { delete cache[kind]; throw error; });
    return cache[kind];
  }
  function reference(card) {
    const type = card.dataset.reconBrief, raw = card.dataset.rbPlaceId || "";
    if (type === "hole" && raw.startsWith("hole:")) return { kind: "hole", id: raw.slice(5) };
    if (["lake", "river"].includes(type) && raw.startsWith("water:")) return { kind: "water", id: raw.slice(6) };
    if (["pier", "launch", "beach"].includes(type) && raw.startsWith(type + ":")) {
      const title = card.querySelector(".rb-htitle h3");
      if (title) return { kind: "place", id: type + ":" + title.textContent.trim() };
    }
    return null;
  }
  function snapshot() {
    const navPlan = root.SalishPlan?.get?.();
    const intentPlan = root.SalishIntent?.read?.()?.plan;
    const basePlan = navPlan || intentPlan || {};
    const plan = (navPlan?.dateStatus === "unverified" || intentPlan?.dateStatus === "unverified")
      ? { ...basePlan, dateStatus: "unverified" } : basePlan;
    // Read the visible strip at click time, before any catalog request.
    const modes = root.SalishModes?.get?.() || plan;
    const choice = root.SalishMapIntent?.filters?.(modes.activity || modes.mode, modes.water, modes.access) || modes;
    return { ...timing(plan, root.SalishTimeScrubber?.getState?.(), root.SalishTime, Date.now()), filters: filters(choice) };
  }
  const serial = { primary: 0, backup: 0 };
  function attach(host) {
    const card = host.querySelector(".rb-card[data-rb-place-id]");
    if (!card || card.querySelector(".trip-actions")) return;
    const lesson = card.querySelector(".rb-reading[data-rb-chapter]");
    const ref = reference(card);
    if (!lesson || !Object.hasOwn(lessons, lesson.dataset.rbChapter) || !ref || !publicKey(ref.kind, ref.id)) return;
    const row = node("div", "", "trip-actions");
    const status = node("span");
    status.setAttribute("role", "status");
    for (const slot of slots) {
      const primary = slot === "primary";
      const button = node("button", primary ? "Save trip" : "Save backup");
      button.type = "button";
      button.dataset.tripSave = slot;
      button.addEventListener("click", async () => {
        if (button.disabled) return;
        const current = reference(card);
        if (!current || current.id !== ref.id || current.kind !== ref.kind) return;
        const request = ++serial[slot];
        button.disabled = true;
        status.textContent = "Saving…";
        try {
          const selection = snapshot();
          if (selection.dateStatus === "unverified") {
            status.textContent = "Trip date is unverified. Choose a valid date before saving this trip.";
            return;
          }
          const data = await catalog(ref.kind), spot = resolve(ref, data);
          if (request !== serial[slot]) return;
          if (!spot) { status.textContent = "Couldn’t confirm this place in the public guide."; return; }
          const safeFilters = reconcileFilters(selection.filters, placeContextFor(ref, data));
          update(root.localStorage, slot, { ...spot, ...selection, filters: safeFilters, lesson: lesson.dataset.rbChapter });
          status.replaceChildren(doc.createTextNode(primary ? "Trip saved · " : "Backup saved · "), link("My Water →", "./my-water"));
        } catch (_) { status.textContent = "Couldn’t save here. Check the connection and browser storage."; }
        finally { button.disabled = false; }
      });
      row.append(button);
    }
    row.append(status);
    lesson.after(row);
  }

  const host = doc.getElementById("card"), section = doc.getElementById("tripPair");
  if (host) {
    attach(host);
    new MutationObserver(() => attach(host)).observe(host, { childList: true, subtree: true });
  }
  if (!section) return;
  const grid = doc.getElementById("tripChoices"), note = doc.getElementById("tripNotice");
  function showPair() {
    let pair;
    try { pair = load(root.localStorage); }
    catch (_) { note.textContent = "This browser couldn’t open your saved trips."; return; }
    grid.replaceChildren();
    for (const slot of slots) {
      const item = pair[slot], primary = slot === "primary";
      const box = node("article", "", "trip-choice");
      box.append(node("h3", primary ? "Primary" : "Backup"));
      if (!item) {
        const p = node("p", "Open a place on the chart and choose “" + (primary ? "Save trip" : "Save backup") + "”.");
        box.append(p, link(primary ? "Choose a place →" : "Find an alternative →", "./map"));
      } else {
        box.append(node("h4", item.name), node("p", when(item), "trip-when"));
        if (item.filters) box.append(node("p", selectionLabel(item.filters)));
        const notice = forecastNotice(item);
        if (notice) box.append(node("p", notice, "trip-caution"));
        const rulesWarn = ruleWarning(item);
        if (rulesWarn) {
          const rw = node("p", rulesWarn.text + " ", "trip-caution");
          const rl = link("WDFW rules ↗", rulesWarn.url);
          rl.target = "_blank";
          rl.rel = "noopener noreferrer";
          rw.append(rl);
          box.append(rw);
        }
        const access = item.access;
        if (access && access.address) box.append(node("p", access.name + " · " + access.address));
        else box.append(node("p", access ? "Verify entry with the site operator." : "No access point confirmed. Check before visiting."));
        if (access) {
          const source = link("Access source ↗", access.source);
          source.target = "_blank";
          source.rel = "noopener noreferrer";
          box.append(source);
        }
        const actions = node("div", "", "trip-paths");
        actions.append(link("View on chart", chartUrl(item)), link(lessons[item.lesson] + " →", lessonUrl(item)));
        const clear = node("button", "Remove");
        clear.type = "button";
        clear.setAttribute("aria-label", "Remove " + slot + " trip to " + item.name);
        clear.addEventListener("click", () => {
          try {
            update(root.localStorage, slot, null);
            showPair();
            note.textContent = (primary ? "Primary trip" : "Backup") + " removed.";
            grid.children[primary ? 0 : 1].querySelector("a").focus();
          } catch (_) { note.textContent = "This browser couldn’t remove the trip."; }
        });
        actions.append(clear);
        box.append(actions);
      }
      grid.append(box);
    }
    section.hidden = false;
  }
  function refreshRules(reconnect) {
    if (root.SalishEmergency && typeof root.SalishEmergency.loadFeed === "function") {
      root.SalishEmergency.loadFeed(null, reconnect ? { fromReconnect: true } : undefined)
        .then(() => showPair())
        .catch(() => showPair());
    }
  }
  root.addEventListener("storage", event => { if (event.key === key || event.key === null) showPair(); });
  root.addEventListener("pageshow", showPair);
  root.addEventListener("offline", () => {
    if (root.SalishEmergency && typeof root.SalishEmergency.setFeed === "function") {
      root.SalishEmergency.setFeed(null);
    }
    showPair();
  });
  root.addEventListener("online", () => {
    showPair();
    refreshRules(true);
  });
  refreshRules(false);
  showPair();
})(typeof window !== "undefined" ? window : null);
