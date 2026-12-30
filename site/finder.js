/* Lazy trip finder. All GPS and origin matching stays in this closure. */
(function () {
  "use strict";
  const box = document.getElementById("legalFinder"), rules = window.SalishFinderRules;
  if (!box || !rules) return;
  box.innerHTML = `<details class="lf"><summary>Find fishing near a town or water</summary>
    <form autocomplete="off">
      <div class="lf-origin"><label for="lfFrom">From</label><span><input required list="lfPlaces" id="lfFrom" maxlength="120" placeholder="Town, park or water">
        <button type="button" id="lfGPS" aria-label="Near me, use location on this device">Near me</button></span></div>
      <datalist id="lfPlaces"></datalist>
      <label>When<select id="lfWhen"><option value="today">Today</option><option value="weekend">This weekend</option><option value="pick">Pick date</option></select></label>
      <label hidden>Date in Washington<input disabled type="date" id="lfDate"></label>
      <label>Within<select id="lfWithin"><option value="30">30 min</option><option value="90">90 min</option><option value="180">3 hr</option></select></label>
      <label>Water<select id="lfWater"><option value="any">Any water</option><option value="fresh">Fresh</option><option value="salt">Salt</option></select></label>
      <label>Access or activity<select id="lfMode"><option value="all">All</option><option value="shore">Shore &amp; pier</option>
        <option value="boat">Boat</option><option value="rivers" hidden>Rivers &amp; lakes</option>
        <option value="clam">Clam beaches</option><option value="crab">Crab</option></select></label>
      <button type="submit">Check options</button>
    </form>
    <p class="lf-note">Travel estimates include winter pass buffers and at least 45 minutes for a ferry trip. Check sailing times, traffic and access before leaving. Your location stays on this device.</p>
    <div role="status"></div><div class="lf-results"></div>
    <div class="lf-links"><a href="https://wdfw.wa.gov/fishing/regulations">Statewide rules</a>
      <a href="https://app.leg.wa.gov/WAC/default.aspx?cite=220-312">Water rules</a>
      <a href="https://app.leg.wa.gov/WAC/default.aspx?cite=220-311">Marine areas</a>
      <a href="https://wdfw.wa.gov/fishing/regulations/emergency-rules">Emergency changes</a>
      <a href="https://doh.wa.gov/community-and-environment/shellfish/beach-closures">DOH shellfish</a>
      <a href="https://doh.wa.gov/data-and-statistical-reports/washington-tracking-network-wtn/fish-advisories/fish-consumption-advisories-washington-state">DOH fish advisories</a>
      <a href="https://wsdot.com/Travel/Real-time/Map/">Road conditions</a></div></details>`;
  const q = s => box.querySelector(s), from = q("#lfFrom"), when = q("#lfWhen"), pick = q("#lfDate"),
    water = q("#lfWater"), mode = q("#lfMode"), info = q("[role=status]"), results = q(".lf-results");
  const towns = (window.SalishTowns || []).map(([name,lat,lon]) => ({name,lat,lon}));
  let version = 0, gps = null, catalog, expiry, travel;
  function add(parent, tag, label, href) {
    const el = document.createElement(tag);
    el.textContent = label;
    if (href) el.href = href;
    parent.append(el);
    return el;
  }
  function reset() {
    version++;
    clearTimeout(expiry);
    results.replaceChildren();
    info.textContent = "";
  }
  function activity(state) {
    reset();
    const value = state?.access || state?.activity;
    water.value = state?.water || (state?.activity === "rivers" ? "fresh" : "any");
    mode.value = ["shore","boat","crab","clam"].includes(value) ? value : "all";
  }
  if (window.SalishModes?.get) activity(window.SalishModes.get());
  else if (window.SalishPlan?.get) activity(window.SalishPlan.get());
  window.addEventListener("salish:activity", e => activity(e.detail));
  water.onchange = () => {
    if (mode.value === "rivers" || (water.value === "fresh" && ["crab","clam"].includes(mode.value))) mode.value = "all";
  };
  mode.onchange = () => {
    if (["crab","clam"].includes(mode.value)) water.value = "salt";
    else if (mode.value === "rivers") water.value = "fresh";
  };
  function filters() {
    const access = ["shore","boat"].includes(mode.value) ? mode.value : "";
    const type = ["fresh","salt"].includes(water.value) ? water.value : "";
    return {activity:type === "fresh" ? "rivers" : mode.value, water:type, access:access};
  }
  window.addEventListener("salish:town", e => {
    if (towns.some(t => t.name === e.detail.name)) { reset(); gps = null; from.value = e.detail.name; }
  });
  q("form").addEventListener("input", e => {
    if (e.target === from) gps = null;
    reset();
  });
  when.onchange = () => {
    pick.min = rules.day(Date.now());
    pick.max = "2099-12-31";
    pick.required = when.value === "pick";
    pick.parentElement.hidden = pick.disabled = !pick.required;
  };
  // Reopen the planning day, never the previous origin, GPS or results.
  function isIncomingDateUnverified() {
    if (window.SalishPlan?.get?.().dateStatus === "unverified") return true;
    if (window.SalishIntent?.read?.().plan?.dateStatus === "unverified") return true;
    if (window.SalishMapIntent?.parseDateQuery?.(location.search)?.state === "unverified") return true;
    try {
      const q = new URLSearchParams(location.search);
      if (q.getAll("date_status").some(v => String(v || "").trim().toLowerCase() === "unverified")) return true;
      const allDates = q.getAll("date");
      if (allDates.length > 1) return true;
      if (allDates.length === 1) {
        const raw = allDates[0];
        if (!/^20\d\d-\d\d-\d\d$/.test(raw)) return true;
        const d = new Date(raw + "T12:00:00Z");
        if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== raw) return true;
        const allMonths = q.getAll("month");
        if (allMonths.length > 1) return true;
        if (allMonths.length === 1 && allMonths[0] !== "") {
          const expected = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")[Number(raw.slice(5, 7)) - 1];
          if (String(allMonths[0] || "").trim().toLowerCase() !== expected) return true;
        }
      }
    } catch { /* ignore */ }
    return false;
  }
  const tripDay = window.SalishPlan?.get?.().date;
  if (isIncomingDateUnverified()) {
    when.value = "pick";
    when.onchange();
    pick.value = "";
    info.textContent = "Incoming trip date is invalid or unverified. Pick a valid Washington date or choose Today or This weekend.";
  } else if (tripDay && rules.dates("pick",tripDay,Date.now()).length) {
    when.value = "pick";
    when.onchange();
    pick.value = tripDay;
  }
  window.addEventListener("pagehide", () => { reset(); if (gps) from.value = ""; gps = null; });
  q("#lfGPS").onclick = () => {
    reset(); gps = null; from.value = "";
    const token = version;
    const fail = () => { if (token === version) info.textContent = "Location unavailable. Choose a town or water instead."; };
    if (!navigator.geolocation) return fail();
    info.textContent = "Locating on this device…";
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (token !== version) return;
      gps = {lon:coords.longitude, lat:coords.latitude};
      from.value = "Near me"; info.textContent = "Location ready on this device.";
    }, fail, {timeout:8000, maximumAge:0});
  };
  async function get(name, live) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 6500);
    try {
      const r = await fetch("./data/" + name, {cache:live ? "no-store" : "no-cache", signal:ctrl.signal});
      if (r.status !== 200 || r.redirected || (live && r.headers.has("x-st-from-cache"))) return null;
      return await r.json();
    } catch { return null; } finally { clearTimeout(timer); }
  }
  function valid(p) { return p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon); }
  function choices(places) {
    const all = towns.concat(places), names = new Map();
    for (const p of all) {
      const key = p.name.toLowerCase();
      names.set(key,(names.get(key) || 0) + 1);
    }
    return all.map(p => ({point:p,label:names.get(p.name.toLowerCase()) === 1 ? p.name :
      p.name + " (" + (p.kind || "town") + ")"}));
  }
  function load() {
    if (catalog) return catalog;
    catalog = Promise.all([get("places.geojson"),get("waters.json"),get("wa_places_index.json")]).then(([geo, waters, compact]) => {
      travel = window.SalishTravelBarriers?.createDriveAdapter({placesIndex:compact,allowFerry:true});
      const candidates = (geo?.features || []).filter(f => f.geometry?.type === "Point").map(f => {
        const {kind,name,marine_area,sub_area_id} = f.properties;
        const [lon,lat] = f.geometry.coordinates;
        const pierUnit = kind === "pier" ? "pier:" + String(name || "").toLowerCase().replace(/\bfishing\b|\bpier\b/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") : "";
        return {kind,name,lon,lat,spot:"place:" + kind + ":" + name,unit:sub_area_id || (marine_area ? "ma:" + marine_area : ""),sub_area_id:sub_area_id || "",pierUnit};
      });
      for (const {id,name,lon,lat,accessPoint,accessLeads} of waters?.waters || [])
        candidates.push({kind:"water",name,lon,lat,accessPoint,accessLeads,spot:"water:" + id,unit:"water:" + id});
      // An offline index can supply origins. It cannot certify fishing destinations.
      if (!waters && travel) {
        for (const point of travel.listPlaces()) {
          if (point.kind !== "town" && !towns.some(t => t.name === point.name)) towns.push(point);
        }
      }
      const seen = new Map();
      for (const p of candidates) seen.set(p.spot,(seen.get(p.spot) || 0) + 1);
      const places = candidates.filter(p => valid(p) && seen.get(p.spot) === 1);
      const list = q("#lfPlaces"); list.replaceChildren();
      for (const {label} of choices(places)) add(list,"option",label).value = label;
      if (!geo || !waters) catalog = null;
      return places;
    });
    return catalog;
  }
  q("details").ontoggle = () => { if (q("details").open) load(); else reset(); };
  function group(title, list, expanded) {
    const panel = add(results,"details","");
    add(panel,"summary",title + " (" + list.length + ")");
    panel.open = expanded;
    const rendered = new Set();
    for (const {dest,route,date,emergency} of list) {
      const dateKey = date || "unverified";
      if (rendered.has(dest.spot + "|" + dateKey)) continue;
      rendered.add(dest.spot + "|" + dateKey);
      const item = add(panel,"div","");
      const params = new URLSearchParams({spot:dest.spot});
      if (date && /^20\d\d-\d\d-\d\d$/.test(date)) {
        params.set("month","jan feb mar apr may jun jul aug sep oct nov dec".split(" ")[Number(date.slice(5,7))-1]);
        params.set("date",date);
      } else {
        params.set("date_status","unverified");
      }
      const skill = window.SalishPlan?.get?.().skill;
      if (["first-day","weekend","seasoned","pro"].includes(skill)) params.set("skill",skill);
      const options = filters();
      if (options.water === "fresh") params.set("activity","rivers");
      else params.set("activity",mode.value);
      if (options.water) params.set("water",options.water);
      if (options.access) params.set("access",options.access);
      add(item,"a",dest.name,"./map.html?" + params);
      if (dest.kind === "water" && options.access) {
        const point = dest.accessPoint;
        if (point?.name && ["www.cityofmlt.com","wdfw.wa.gov","parks.wa.gov"].some(host => rules.trusted(point.source?.url,host)))
          add(item,"a",point.name + " · " + point.source.title,point.source.url);
        add(item,"small",options.access === "shore" ? "Check shore or pier access before you go." :
          "Confirm launch access and boating restrictions before you go.");
      }
      add(item,"small",(date || "Trip date unverified") + " · ~" + route.minutes + " min · " + route.via);
      for (const c of emergency?.explicitClosures || []) {
        const span = c.start && c.end ? " (" + c.start + " through " + c.end + " PT)" : "";
        const label = "Closure/restriction · " + (c.species ? c.species + " · " : "") + (c.rule_text || c.status) + span;
        if (rules.trusted(c.source_url, "wdfw.wa.gov")) add(item, "a", label, c.source_url);
        else add(item, "small", label);
      }
      for (const [key,label] of [["active","Emergency rule in effect"],["scheduled","Scheduled rule change"],["unresolved","WDFW notice · dates unverified"]]) {
        for (const n of emergency?.[key] || []) {
          const title = label + " · " + n.title + (key === "unresolved" ? "" : " (" + n.effective_start + " through " + n.effective_end + " PT)");
          if (rules.trusted(n.link,"wdfw.wa.gov")) add(item,"a",title,n.link);
          else add(item,"small",title);
        }
      }
      if (emergency?.coverageWarning)
        add(item,"a",emergency.coverageWarning,"https://wdfw.wa.gov/fishing/regulations/emergency-rules");
      for (const entry of list.filter(x => x.dest === dest && x.date === date)) {
        const r = entry.row;
        if (!r) { add(item,"small","No exact schedule. Verify this water and access point."); continue; }
        const note = r.species.replace(/-/g," ") + " · " + r.unit + " · checked " + r.checked_on;
        const allowed = ["wdfw.wa.gov","app.leg.wa.gov","lawfilesext.leg.wa.gov","www.eregulations.com"];
        if (allowed.some(d => rules.trusted(r.source_url,d))) add(item,"a",note,r.source_url);
        else add(item,"small",note);
        if (entry.evidence) {
          add(item,"small",entry.evidence.conditions);
          for (const key of ["statewide","reach","emergency","health"])
            add(item,"a",key + " · " + entry.evidence[key].checked_at,entry.evidence[key].source_url);
        }
      }
      if (rendered.size === 8) { add(panel,"small","Showing up to eight nearest places and dates."); break; }
    }
  }
  q("form").onsubmit = async e => {
    e.preventDefault(); reset();
    const token = version;
    info.textContent = "Checking places, dates and notices…";
    try {
      const places = await load();
      if (token !== version) return;
      const key = from.value.trim().toLowerCase();
      const words = name => name.toLowerCase().split(/\s+/).sort().join(" ");
      const tokens = words(key);
      const matches = choices(places).filter(c => c.label.toLowerCase() === key ||
        (c.point.kind === "water" && words(c.label) === tokens)).map(c => c.point);
      const origin = gps || (matches.length === 1 && matches[0]) || towns.find(t => t.name.toLowerCase() === key);
      if (!origin) { info.textContent = "Select one unambiguous town, park or water from the list."; return; }
      const boot = await get("boot.json",true);
      if (token !== version) return;
      const available = name => boot?.available_feeds?.includes(name) ? get(name,true) : null;
      const [index,feed] = await Promise.all([available("finder.json"),available("emergency_rules.json")]);
      if (token !== version) return;
      const now = Date.now(), days = rules.dates(when.value,pick.value,now);
      if (!days.length) { info.textContent = "Pick today or a future date in Washington."; return; }
      if (!places.length || !window.SalishDrive || !travel) throw Error();
      const ready = index?.schema === 1 && Array.isArray(index.rules) && index.rules.length;
      const options = filters();
      const destinations = places.filter(p => {
        if (options.water === "salt") return p.unit.startsWith("ma:");
        if (p.kind !== "water") return options.water !== "fresh";
        return !options.access || p.accessLeads?.includes(options.access);
      });
      const report = rules.screen(origin,days,options.activity,+q("#lfWithin").value,destinations,
        ready ? index : {rules:[]},feed,now,travel.estimate);
      // A water's schedule never establishes that a particular access method
      // is available. Keep closures excluded and show the source for a lead.
      const checkAccess = options.water !== "salt" && options.access;
      if (checkAccess && !options.water) {
        for (const tier of ["open", "scheduled"]) {
          report.verify.push(...report[tier].filter(item => item.dest.kind === "water"));
          report[tier] = report[tier].filter(item => item.dest.kind !== "water");
        }
      }
      if (checkAccess) {
        if (options.water) report.verify.push(...report.open.splice(0), ...report.scheduled.splice(0));
        report.verify.sort((a,b) => a.route.minutes - b.route.minutes || (a.date || "").localeCompare(b.date || ""));
      }
      info.textContent = (ready ? "" : "Schedule unavailable. ") +
        (checkAccess ? "Water markers do not confirm " + (options.access === "shore" ? "shore" : "boat") + " access. " :
        report.open.length ? "Read all conditions before fishing. " : "No opening verified for this trip. ");
      const incomplete = report.unverified ||
        [report.open,report.verify,report.scheduled].some(list => list.some(x => x.emergency?.coverageWarning));
      if (report.unverified || incomplete)
        add(info,"a","Emergency rules unverified — check WDFW ↗","https://wdfw.wa.gov/fishing/regulations/emergency-rules");
      else add(info,"span","Emergency notices checked " + feed.fetched_ok_at + ".");
      group("Rule-Checked Open",report.open,true);
      if (days.some(d => d > rules.day(now))) group("Scheduled / Verify Day-of-Trip",report.scheduled,true);
      add(results,"p","Filtered Out: Closed/Restricted (" + report.excluded + ")");
      add(results,"small","Counts cover place, species and date combinations. Area schedules do not confirm access, gear, limits or local exceptions.");
      if (report.verify.length) group(checkAccess && options.water ? "Verify first · freshwater access" : "Verify first · other places",report.verify,!!checkAccess);
      if (!travel.estimate(origin,origin) && !report.verify.length && !report.scheduled.length && !report.open.length)
        add(results,"p","No road estimates from this origin yet. Choose a nearby town or check the road map below.");
      else if (!report.verify.length && !report.scheduled.length && !report.open.length)
        add(results,"p","No matches within this estimate. Try a wider time window or another town.");
      if (report.unlocated) add(results,"small",report.unlocated + " destinations lack a supported road estimate.");
      const deadlines = report.open.flatMap(({evidence}) =>
        [Date.parse(evidence.valid_until), ...["statewide","reach","emergency","health"].map(k =>
          Date.parse(evidence[k].checked_at) + 86400000)]);
      if (rules.current(feed,now)) deadlines.push(Date.parse(feed.fetched_ok_at) + 86400000);
      expiry = setTimeout(() => { reset(); info.textContent = "Check again for current rules."; },
        Math.max(1,Math.min(300000,...deadlines.map(t => t - now))));
    } catch {
      if (token === version) { reset(); info.textContent = "Trip check unavailable. Verify directly with the agencies below."; }
    }
  };
})();
