/* Area schedules support planning. Exact trip reviews are separate evidence. */
(function (root) {
  "use strict";
  const DAY = 86400000;
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit" });
  const day = time => calendar.format(time);
  function validDateStr(str) {
    if (typeof str !== "string" || !/^20\d\d-\d\d-\d\d$/.test(str)) return false;
    const d = new Date(str + "T12:00:00Z");
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === str;
  }
  function dates(when, pick, now) {
    const today = day(now), t = Date.parse(today + "T00:00:00Z");
    if (when === "today") return [today];
    if (when === "weekend") {
      const weekday = new Date(t).getUTCDay();
      if (!weekday) return [today];
      return [6,7].map(n => new Date(t + (n - weekday) * DAY).toISOString().slice(0,10));
    }
    return when === "pick" && validDateStr(pick) && pick >= today ? [pick] : [];
  }
  function fresh(iso, now) {
    const t = typeof iso === "string" && /Z$/.test(iso) && Date.parse(iso);
    return Number.isFinite(t) && t <= now && now - t < DAY;
  }
  function current(feed, now) {
    if (root.SalishEmergency && typeof root.SalishEmergency.isFeedFresh === "function") {
      return root.SalishEmergency.isFeedFresh(feed, now);
    }
    return !!feed && feed.status === "ok" && feed.coverage === "advisory_only" &&
      feed.feed_url === "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss" &&
      fresh(feed.fetched_ok_at, now) && /^sha256:[0-9a-f]{64}$/.test(feed.snapshot_hash) &&
      Array.isArray(feed.notices) && feed.notices.length > 0 &&
      feed.notices.every(n => n && n.guid && n.title && n.link && n.hash);
  }
  const domains = {statewide:"wdfw.wa.gov",reach:"app.leg.wa.gov",emergency:"wdfw.wa.gov",health:"doh.wa.gov"};
  function trusted(url, domain) {
    try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password &&
      u.hostname === domain && u.pathname !== "/"; } catch { return false; }
  }
  function reviewed(checks, dest, row, date, feed, now) {
    if (date !== day(now) || !current(feed, now) || !Array.isArray(checks) ||
        row.start_time || row.end_time || row.place_type !== "any") return false;
    const exact = checks.filter(c => c && c.spot === dest.spot && c.unit === row.unit &&
      c.species === row.species && c.date === date);
    const c = exact[0];
    if (exact.length !== 1 || typeof c.reviewer !== "string" || !c.reviewer.trim() || c.rule_id !== row.id ||
        typeof c.conditions !== "string" || !c.conditions.trim() ||
        c.snapshot_hash !== feed.snapshot_hash || !fresh(c.valid_from, now) ||
        !Number.isFinite(Date.parse(c.valid_until)) || !/Z$/.test(c.valid_until) ||
        Date.parse(c.valid_until) <= now || day(Date.parse(c.valid_until)-1) !== date || Date.parse(c.valid_until) - Date.parse(c.valid_from) > DAY) return false;
    return Object.keys(domains).every(k => {
      const proof = c[k];
      return proof && proof.decision === "clear" && fresh(proof.checked_at, now) &&
        trusted(proof.source_url, domains[k]) && (k !== "emergency" ||
          Date.parse(proof.checked_at) >= Date.parse(feed.fetched_ok_at));
    }) && c;
  }
  const crustaceans = /crab|dungeness|shrimp/;
  function matches(species, mode) {
    if (mode === "clam") return /clam|oyster|mussel/.test(species);
    if (mode === "crab") return /crab|dungeness/.test(species);
    if (mode === "shore") return !crustaceans.test(species);
    return true;
  }
  function screen(origin, when, mode, limit, places, index, feed, now, drive) {
    const result = {open:[], scheduled:[], verify:[], excluded:0, unlocated:0, unverified:!current(feed,now)};
    const scoped = new Map();
    function assess(dest, date) {
      const targetUnit = dest.sub_area_id || dest.unit || "";
      const pierUnit = dest.kind === "pier" && dest.pierUnit ? dest.pierUnit : "";
      const key = targetUnit + "|" + pierUnit + "|" + String(date ?? "");
      if (!scoped.has(key)) {
        const target = {};
        if (pierUnit) {
          target.unit_id = pierUnit;
          if (dest.sub_area_id) target.sub_area_id = dest.sub_area_id;
          else if (targetUnit.startsWith("ma:")) target.marine_area_code = targetUnit.slice(3);
        } else if (dest.sub_area_id) {
          target.sub_area_id = dest.sub_area_id;
        } else if (targetUnit) {
          target.unit_id = targetUnit;
        }
        const answer = root.SalishEmergency?.summarizeForFinder?.(target, feed, { freshnessNow: now, now, targetDate: date, baselineRules: index.rules });
        if (!answer || answer.status === "unverified" || answer.coverageWarning) result.unverified = true;
        scoped.set(key, answer);
      }
      return scoped.get(key);
    }
    const byUnit = new Map();
    for (const r of index.rules) {
      if (!matches(r.species, mode)) continue;
      if (!byUnit.has(r.unit)) byUnit.set(r.unit, []);
      byUnit.get(r.unit).push(r);
    }
    const eligible = places.filter(p => {
      if (p.kind === "water" && (mode === "boat" || mode === "shore")) return !!p.accessLeads?.includes(mode);
      if (mode === "clam") return p.kind === "beach";
      if (mode === "boat") return p.kind === "launch";
      if (mode === "shore") return p.kind === "pier" || p.kind === "beach";
      if (mode === "rivers") return p.kind === "water";
      if (mode === "crab") return p.kind !== "water";
      return true;
    });
    for (const dest of eligible) {
      let routed = false;
      for (const date of when) {
        const validDate = validDateStr(date);
        const safeDate = validDate ? date : null;
        const route = drive(origin, dest, {date: safeDate});
        if (!route || !Number.isFinite(route.minutes) || route.minutes < 0) continue;
        routed = true;
        if (route.minutes > limit) continue;
        const emergency = assess(dest, date);
        const item = {dest, route, date: safeDate, emergency};
        if (!validDate) {
          result.unverified = true;
          result.verify.push(item);
          continue;
        }
        const wd = ["sun","mon","tue","wed","thu","fri","sat"][new Date(date + "T12:00:00Z").getUTCDay()];
        const grouped = new Map();
        for (const r of byUnit.get(dest.unit) || []) {
          if (r.start > date || r.end < date || (r.weekdays && !r.weekdays.includes(wd))) continue;
          if (!grouped.has(r.species)) grouped.set(r.species, []);
          grouped.get(r.species).push(r);
        }
        const hasEmergencyClosure = Array.isArray(emergency?.active) && emergency.active.some(n => n.action === "closure");
        if (!grouped.size) {
          if (hasEmergencyClosure) result.excluded++;
          else result.verify.push(item);
        }
        for (const rows of grouped.values()) {
          const row = rows[0];
          if (rows.some(r => r.status !== "open") || hasEmergencyClosure) { result.excluded++; continue; }
          const evidence = emergency?.allowOpen === true && rows.length === 1 &&
            reviewed(index.checks, dest, row, date, feed, now);
          const unverifiedEmergency = !emergency || emergency.status === "unverified" || emergency.status === "active_rule" ||
            emergency.ambiguousBoundary === true || (Array.isArray(emergency.unresolved) && emergency.unresolved.length > 0);
          const tier = evidence ? "open" : date > day(now) && rows.length === 1 &&
            !unverifiedEmergency ? "scheduled" : "verify";
          result[tier].push({...item, row, evidence});
        }
      }
      if (!routed) result.unlocated++;
    }
    for (const key of ["open","scheduled","verify"]) result[key].sort((a,b) =>
      a.route.minutes - b.route.minutes || (a.date || "").localeCompare(b.date || "") || a.dest.name.localeCompare(b.dest.name));
    return result;
  }
  root.SalishFinderRules = {day, dates, fresh, current, screen, trusted};
})(window);
