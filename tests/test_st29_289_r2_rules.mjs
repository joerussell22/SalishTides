// ST29-289-BUILD-R2 Item 1: Rule Applicability acceptance tests (offline, deterministic).
// Run: node --test tests/test_st29_289_r2_rules.mjs
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");

function parseRssViaPython(itemsXml, nowIso = "2026-10-10T18:00:00Z") {
  const py = `
import datetime as dt, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import fetch_emergency_rules as fer
units = json.loads((Path(sys.argv[1]) / "site/data/units.json").read_text(encoding="utf-8"))["units"]
waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
now = dt.datetime.fromisoformat(sys.argv[2].replace("Z", "+00:00"))
raw = ("<rss version='2.0'><channel><title>WDFW</title>" + sys.argv[3] + "</channel></rss>").encode("utf-8")
rows = fer.parse(raw, now, waters)
out = {
    "schema_version": getattr(fer, "SCHEMA_VERSION", 1),
    "generated_utc": fer.zulu(now),
    "fetched_ok_at": fer.zulu(now),
    "feed_url": fer.RSS,
    "source_url": fer.SOURCE,
    "coverage": "advisory_only",
    "status": "ok",
    "notices": rows,
    "snapshot_hash": fer.fingerprint(rows),
}
print(json.dumps(out))
`;
  const stdout = execFileSync("python", ["-B", "-c", py, ROOT, nowIso, itemsXml], { encoding: "utf8" });
  return JSON.parse(stdout);
}

function rssItem({ slug, title, body, pubDate = "Fri, 09 Oct 2026 15:59:19 -0700" }) {
  return `<item><guid>${slug}</guid><title>${title}</title>` +
    `<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/${slug}</link>` +
    `<pubDate>${pubDate}</pubDate><description><![CDATA[${body}]]></description></item>`;
}

function loadEmergencyStack(nowMs) {
  const events = {};
  const document = {
    createElement: () => ({}),
    head: { appendChild() {} },
    addEventListener() {}
  };
  const window = {
    addEventListener(type, fn) { events[type] = fn; }
  };
  const ctx = vm.createContext({
    window,
    globalThis: window,
    document,
    navigator: { onLine: true },
    URL,
    URLSearchParams,
    Intl,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [nowMs])); }
      static now() { return nowMs; }
    }
  });
  for (const file of ["site/emergency.js", "site/recon.js", "site/finder-rules.js"]) {
    vm.runInContext(read(file), ctx);
  }
  return {
    api: window.SalishEmergency,
    recon: window.SalishRecon,
    finderRules: window.SalishFinderRules,
    window,
    ctx
  };
}

// Verbatim Locations: text from 8203104361 + body prose mentioning closed MA 10/11/12/13.
const NOTICE_26_208 = rssItem({
  slug: "26-208-137286",
  title: "Some areas of Puget Sound reopening for late-season recreational crab fishing",
  pubDate: "Tue, 29 Sep 2026 17:08:12 -0700",
  body: `<p><strong>Action:</strong> Opens late-season recreational crab fishing.</p>
<p><strong>Effective date:</strong> Oct. 1 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Dungeness, red rock, and graceful crab.</p>
<p><strong>Locations:</strong> Marine Area 4 east of the Tatoosh-Bonilla line, Marine Area 5, Marine Area 6, Marine Area 7, Marine Area 9, and Marine Area 12 north of a line projected due east from Ayock Point.</p>
<p><strong>Other information:</strong> Marine Areas 8-1, 8-2, 10, 11, 12 south of Ayock Point, and 13 remain closed to recreational crabbing at this time.</p>`
});

const NOTICE_26_224 = rssItem({
  slug: "26-224-137698",
  title: "Marine Area 8-1 (Deception Pass, Hope Island, and Skagit Bay) and Marine Area 8-2 (Ports Susan and Gardner) opening for late-season recreational crab fishing",
  pubDate: "Fri, 09 Oct 2026 15:59:19 -0700",
  body: `<p><strong>Action:</strong> Opens late-season recreational crab fishing.</p>
<p><strong>Effective date:</strong> Oct. 10 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Dungeness, red rock, and graceful crab.</p>
<p><strong>Locations:</strong> Marine Areas 8-1 and 8-2.</p>
<p><strong>Other information:</strong> Marine Areas 10, 11, 12 south of Ayock Point, and 13 remain closed to recreational crab fishing.</p>`
});

// Prior closure on 8-1/8-2 repealed on Oct 10 by 26-224.
const NOTICE_PRIOR_CLOSURE_8 = rssItem({
  slug: "26-190-prior-crab-closure-8",
  title: "Marine Areas 8-1 and 8-2 closed for recreational crab fishing",
  pubDate: "Tue, 08 Sep 2026 10:00:00 -0700",
  body: `<p><strong>Action:</strong> Closes recreational crab fishing.</p>
<p><strong>Effective date:</strong> Sept. 8 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Dungeness crab.</p>
<p><strong>Locations:</strong> Marine Areas 8-1 and 8-2.</p>`
});

const NOTICE_OCT10_REPEAL = rssItem({
  slug: "26-224-repeal-prior-8",
  title: "Repeals prior Marine Areas 8-1 and 8-2 crab closure",
  pubDate: "Fri, 09 Oct 2026 16:00:00 -0700",
  body: `<p><strong>Action:</strong> Repeals notice 26-190-prior-crab-closure-8.</p>
<p><strong>Effective date:</strong> Oct. 10 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Dungeness crab.</p>
<p><strong>Locations:</strong> Marine Areas 8-1 and 8-2.</p>
<p><strong>Other information:</strong> Supersedes 26-190-prior-crab-closure-8 effective Oct. 10, 2026.</p>`
});

const NOTICE_MISSING_LOCATION = rssItem({
  slug: "26-901-missing-location",
  title: "Marine Area 10 crabbing update",
  pubDate: "Fri, 09 Oct 2026 12:00:00 -0700",
  body: `<p><strong>Effective date:</strong> Oct. 10 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Dungeness crab.</p>
<p>Marine Area 10 and Marine Area 13 are mentioned only in body prose with no Location field.</p>`
});

const NOTICE_AMBIGUOUS_SPECIES = rssItem({
  slug: "26-902-ambiguous-species",
  title: "Marine Area 10 gear update",
  pubDate: "Fri, 09 Oct 2026 12:05:00 -0700",
  body: `<p><strong>Effective date:</strong> Oct. 10 through Dec. 31, 2026.</p>
<p><strong>Locations:</strong> Marine Area 10.</p>
<p><strong>Action:</strong> Restricts gear.</p>`
});

const NOTICE_AMBIGUOUS_DATE = rssItem({
  slug: "26-903-ambiguous-date",
  title: "Marine Area 10 date unclear",
  pubDate: "Fri, 09 Oct 2026 12:10:00 -0700",
  body: `<p><strong>Effective date:</strong> Until further notice.</p>
<p><strong>Species affected:</strong> Chinook salmon.</p>
<p><strong>Locations:</strong> Marine Area 10.</p>`
});

const NOTICE_MA12_UNMAPPED_PARTIAL = rssItem({
  slug: "26-904-ma12-partial-dabob",
  title: "Marine Area 12 partial boundary restriction",
  pubDate: "Fri, 09 Oct 2026 12:15:00 -0700",
  body: `<p><strong>Action:</strong> Restricts retention.</p>
<p><strong>Effective date:</strong> Oct. 10 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Coho salmon.</p>
<p><strong>Locations:</strong> Marine Area 12 south of Dabob Bay entrance.</p>`
});

const NOTICE_EXPLICIT_CLOSURE_MA10 = rssItem({
  slug: "26-905-ma10-explicit-closure",
  title: "Marine Area 10 closed to chinook retention",
  pubDate: "Fri, 09 Oct 2026 12:20:00 -0700",
  body: `<p><strong>Action:</strong> Closes chinook salmon retention.</p>
<p><strong>Effective date:</strong> Oct. 1 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Chinook salmon.</p>
<p><strong>Locations:</strong> Marine Area 10.</p>`
});

const FINDER_INDEX = JSON.parse(read("site/data/finder.json"));

function makeDatedFeed(baseFeed, asOfIso) {
  return {
    ...baseFeed,
    generated_utc: asOfIso,
    fetched_ok_at: asOfIso
  };
}

test("1. Parser scopes ONLY from labeled Location:/Locations: fields — 26-208 & 26-224 never pollute MA 10/11/13 or whole MA 4/12", () => {
  const feed = parseRssViaPython(
    NOTICE_26_208 + NOTICE_26_224 + NOTICE_MISSING_LOCATION + NOTICE_MA12_UNMAPPED_PARTIAL,
    "2026-10-10T18:00:00Z"
  );
  const byGuid = Object.fromEntries(feed.notices.map(n => [n.guid, n]));

  // 26-224: ONLY ma:8-1 and ma:8-2 (NOT 10, 11, 12, 13!)
  assert.deepEqual(byGuid["26-224-137698"].scope.unit_ids, ["ma:8-1", "ma:8-2"]);
  assert.deepEqual(byGuid["26-224-137698"].scope.marine_area_codes, ["8-1", "8-2"]);
  assert.equal(byGuid["26-224-137698"].scope.unresolved, false);
  assert.equal(byGuid["26-224-137698"].scope.location_source, "explicit_field");
  assert.equal(byGuid["26-224-137698"].effective_start, "2026-10-10");
  assert.equal(byGuid["26-224-137698"].effective_end, "2026-12-31");

  // 26-208: ONLY ma:4/east-of-bonilla-tatoosh, ma:5, ma:6, ma:7, ma:9, ma:12/north-ayock
  // NEVER ma:4, ma:8-1, ma:8-2, ma:10, ma:11, ma:12, ma:12/south-ayock, ma:13!
  assert.deepEqual(byGuid["26-208-137286"].scope.marine_area_codes, ["5", "6", "7", "9"]);
  assert.deepEqual(
    byGuid["26-208-137286"].scope.sub_area_ids,
    ["ma:12/north-ayock", "ma:4/east-of-bonilla-tatoosh"]
  );
  assert.deepEqual(
    byGuid["26-208-137286"].scope.unit_ids,
    ["ma:12/north-ayock", "ma:4/east-of-bonilla-tatoosh", "ma:5", "ma:6", "ma:7", "ma:9"]
  );
  assert.equal(byGuid["26-208-137286"].scope.unresolved, false);

  // Missing Location(s) -> unresolved, NEVER matches MA 10 or MA 13
  assert.equal(byGuid["26-901-missing-location"].scope.unresolved, true);
  assert.equal(byGuid["26-901-missing-location"].scope.location_missing, true);
  assert.deepEqual(byGuid["26-901-missing-location"].scope.unit_ids, []);

  // Unmapped partial MA 12 boundary -> unresolved partial_areas ["ma:12"], NEVER whole ma:12
  assert.equal(byGuid["26-904-ma12-partial-dabob"].scope.unresolved, true);
  assert.deepEqual(byGuid["26-904-ma12-partial-dabob"].scope.unit_ids, []);
  assert.ok(byGuid["26-904-ma12-partial-dabob"].scope.partial_areas.includes("ma:12"));
});

test("2. Fixed Pacific dates (Oct 9, Oct 10, Dec 31 2026, Jan 1 2027), Oct 10 repeal, positive 8-1/8-2, and NO wrong MA 10/13 active/open label", () => {
  const baseFeed = parseRssViaPython(
    NOTICE_26_208 + NOTICE_26_224 + NOTICE_PRIOR_CLOSURE_8 + NOTICE_OCT10_REPEAL + NOTICE_MISSING_LOCATION,
    "2026-10-10T18:00:00Z"
  );

  // 2026-10-09 PT (2026-10-09T19:00:00Z): prior closure active on 8-1/8-2, 26-224 scheduled
  const oct9Iso = "2026-10-09T19:00:00Z";
  const oct9Now = Date.parse(oct9Iso);
  const { api: apiOct9 } = loadEmergencyStack(oct9Now);
  const feedOct9 = makeDatedFeed(baseFeed, oct9Iso);
  for (const ma of ["8-1", "8-2"]) {
    const r = apiOct9.evaluate({ marine_area_code: ma }, feedOct9, { now: oct9Now, targetDate: "2026-10-09" });
    assert.ok(r.active.some(n => n.guid === "26-190-prior-crab-closure-8"), `prior closure active on ${ma} Oct 9`);
    assert.ok(!r.active.some(n => n.guid === "26-224-137698"), `26-224 not active on ${ma} Oct 9`);
    assert.ok(r.scheduled.some(n => n.guid === "26-224-137698"), `26-224 scheduled on ${ma} Oct 9`);
  }

  // 2026-10-10 PT (2026-10-10T19:00:00Z): Oct 10 repeal supersedes prior closure; 26-224 active on 8-1 & 8-2
  const oct10Iso = "2026-10-10T19:00:00Z";
  const oct10Now = Date.parse(oct10Iso);
  const { api: apiOct10 } = loadEmergencyStack(oct10Now);
  const feedOct10 = makeDatedFeed(baseFeed, oct10Iso);
  for (const ma of ["8-1", "8-2"]) {
    const r = apiOct10.evaluate({ marine_area_code: ma }, feedOct10, { now: oct10Now, targetDate: "2026-10-10" });
    assert.ok(!r.active.some(n => n.guid === "26-190-prior-crab-closure-8"), `repealed closure NOT active on ${ma} Oct 10`);
    assert.ok(r.supersededCount >= 1, `repealed closure counted as superseded on ${ma} Oct 10`);
    assert.ok(r.active.some(n => n.guid === "26-224-137698"), `26-224 active on ${ma} Oct 10`);
    assert.equal(r.suppressOpen, true, "no notice alone permits open");
  }

  // 2026-12-31 23:59:59 PT = 2027-01-01T07:59:59Z (still Dec 31 PT -> 26-224 still active)
  const dec31Iso = "2027-01-01T07:59:59Z";
  const dec31Now = Date.parse(dec31Iso);
  const { api: apiDec31 } = loadEmergencyStack(dec31Now);
  const feedDec31 = makeDatedFeed(baseFeed, dec31Iso);
  assert.equal(apiDec31.ptDate(dec31Now), "2026-12-31");
  const r81Dec31 = apiDec31.evaluate({ marine_area_code: "8-1" }, feedDec31, { now: dec31Now });
  assert.ok(r81Dec31.active.some(n => n.guid === "26-224-137698"));

  // 2027-01-01 00:00:00 PT = 2027-01-01T08:00:00Z (expired!)
  const jan1Iso = "2027-01-01T08:00:00Z";
  const jan1Now = Date.parse(jan1Iso);
  const { api: apiJan1 } = loadEmergencyStack(jan1Now);
  const feedJan1 = makeDatedFeed(baseFeed, jan1Iso);
  assert.equal(apiJan1.ptDate(jan1Now), "2027-01-01");
  const r81Jan1 = apiJan1.evaluate({ marine_area_code: "8-1" }, feedJan1, { now: jan1Now });
  assert.equal(r81Jan1.active.length, 0, "expired opening is NOT current on Jan 1 2027 PT");
  assert.ok(r81Jan1.expiredCount >= 1);

  // MA 10 & MA 13: NEVER wrong active/open label from 26-208 or 26-224, retain explicit crab closures + incomplete-coverage warning
  for (const ma of ["10", "13"]) {
    const unit = "ma:" + ma;
    const r = apiOct10.evaluate({ unit_id: unit, species: "dungeness" }, feedOct10, {
      now: oct10Now,
      targetDate: "2026-10-10",
      baselineRules: FINDER_INDEX.rules
    });
    assert.equal(r.active.length, 0, `${unit} must have zero active emergency openings`);
    assert.equal(r.suppressOpen, true);
    assert.ok(r.coverageWarning, `${unit} must keep incomplete-coverage warning`);
    assert.ok(Array.isArray(r.explicitClosures) && r.explicitClosures.length >= 1, `${unit} must retain explicit crab closure`);
    assert.ok(r.explicitClosures[0].source_url && r.explicitClosures[0].end, `${unit} explicit closure retains source & date`);
  }
});

test("3. Area 4 Bonilla-Tatoosh (east, west, unknown) & MA 12 Ayock Point (north, south, unknown, unmapped partial)", () => {
  const baseFeed = parseRssViaPython(NOTICE_26_208 + NOTICE_MA12_UNMAPPED_PARTIAL, "2026-10-10T18:00:00Z");
  const oct10Iso = "2026-10-10T19:00:00Z";
  const oct10Now = Date.parse(oct10Iso);
  const { api } = loadEmergencyStack(oct10Now);
  const feed = makeDatedFeed(baseFeed, oct10Iso);

  // MA 4 east of Bonilla-Tatoosh -> matches 26-208
  const ma4East = api.evaluate({ unit_id: "ma:4/east-of-bonilla-tatoosh" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.ok(ma4East.active.some(n => n.guid === "26-208-137286"));

  // MA 4 west of Bonilla-Tatoosh -> NOT matched as active by east-only notice
  const ma4West = api.evaluate({ unit_id: "ma:4/west-of-bonilla-tatoosh" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.equal(ma4West.active.length, 0);

  // MA 4 unknown side -> unresolved (NOT active, keeps incomplete-coverage warning)
  const ma4Unknown = api.evaluate({ unit_id: "ma:4" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.equal(ma4Unknown.status, "unverified");
  assert.equal(ma4Unknown.active.length, 0);
  assert.equal(ma4Unknown.suppressOpen, true);
  assert.ok(ma4Unknown.coverageWarning);
  assert.equal(ma4Unknown.ambiguousBoundary, true);

  // MA 12 north of Ayock Point -> matches 26-208 (and flags unmapped Dabob partial boundary)
  const ma12North = api.evaluate({ unit_id: "ma:12/north-ayock" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.ok(ma12North.active.some(n => n.guid === "26-208-137286"));
  assert.ok(ma12North.coverageWarning);

  // MA 12 south of Ayock Point -> NOT matched by 26-208, retains explicit closure
  const ma12South = api.evaluate({ unit_id: "ma:12/south-ayock", species: "dungeness" }, feed, {
    now: oct10Now,
    targetDate: "2026-10-10",
    baselineRules: FINDER_INDEX.rules
  });
  assert.equal(ma12South.active.length, 0);
  assert.ok(ma12South.explicitClosures.length >= 1);

  // MA 12 unknown side -> unresolved (NOT active, keeps incomplete-coverage warning)
  const ma12Unknown = api.evaluate({ unit_id: "ma:12" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.equal(ma12Unknown.status, "unverified");
  assert.equal(ma12Unknown.active.length, 0);
  assert.equal(ma12Unknown.suppressOpen, true);
  assert.ok(ma12Unknown.coverageWarning);
  assert.equal(ma12Unknown.ambiguousBoundary, true);
});

test("4. Ambiguous species, ambiguous date, explicit closure, and pre-R2 FR-01 fail-closed snapshot", () => {
  const baseFeed = parseRssViaPython(
    NOTICE_AMBIGUOUS_SPECIES + NOTICE_AMBIGUOUS_DATE + NOTICE_EXPLICIT_CLOSURE_MA10,
    "2026-10-10T18:00:00Z"
  );
  const oct10Iso = "2026-10-10T19:00:00Z";
  const oct10Now = Date.parse(oct10Iso);
  const { api } = loadEmergencyStack(oct10Now);
  const feed = makeDatedFeed(baseFeed, oct10Iso);

  const r = api.evaluate({ unit_id: "ma:10" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  // Explicit closure IS active; ambiguous-species & ambiguous-date notices stay in unresolved, NEVER active!
  assert.deepEqual(Array.from(r.active, n => n.guid), ["26-905-ma10-explicit-closure"]);
  assert.equal(r.active[0].action, "closure");
  const unresGuids = Array.from(r.unresolved, n => n.guid).sort();
  assert.deepEqual(unresGuids, ["26-902-ambiguous-species", "26-903-ambiguous-date"]);
  assert.equal(r.verified, false);
  assert.equal(r.suppressOpen, true);
  assert.ok(r.coverageWarning);

  // Pre-R2 FR-01 snapshot shape (generated_utc present, no explicit_field scope) MUST fail closed on MA 10/13
  const fr01Path = "D:/DEV/Temp/fr01-review-readonly/FR-01/site/data/emergency_rules.json";
  const fr01Raw = existsSync(fr01Path)
    ? JSON.parse(readFileSync(fr01Path, "utf8"))
    : {
        generated_utc: "2026-12-29T19:09:26.183663Z",
        fetched_ok_at: "2026-12-29T19:09:26.183663Z",
        feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
        coverage: "advisory_only",
        status: "ok",
        snapshot_hash: "sha256:" + "5".repeat(64),
        notices: [{
          guid: "26-224-137698",
          title: "Marine Area 8-1 and 8-2 opening for late-season recreational crab fishing",
          link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-224",
          pub_date: "2026-10-09T22:59:19Z",
          effective_start: "2026-10-10",
          effective_end: "2026-12-31",
          scope: { unit_ids: ["ma:10", "ma:13", "ma:8-1", "ma:8-2"], marine_area_codes: ["10", "13", "8-1", "8-2"], scope_level: "marine_area", unresolved: false },
          hash: "sha256:" + "7".repeat(64)
        }]
      };
  const frNow = Date.parse("2026-12-29T19:30:00Z");
  const { api: frApi } = loadEmergencyStack(frNow);
  for (const unit_id of ["ma:10", "ma:13"]) {
    const frRes = frApi.evaluate({ unit_id }, fr01Raw, { now: frNow, targetDate: "2026-12-29" });
    assert.equal(frRes.status, "unverified", `pre-R2 snapshot must fail closed on ${unit_id}`);
    assert.equal(frRes.active.length, 0, `pre-R2 snapshot must NEVER mark ${unit_id} active`);
    assert.equal(frRes.suppressOpen, true);
  }
});

test("5. Cross-surface agreement (Finder, Recon card, Map MA sheet, Today, My Water) & no notice alone makes a trip open", () => {
  const baseFeed = parseRssViaPython(NOTICE_26_208 + NOTICE_26_224, "2026-10-10T18:00:00Z");
  const oct10Iso = "2026-10-10T19:00:00Z";
  const oct10Now = Date.parse(oct10Iso);
  const { api, recon, finderRules } = loadEmergencyStack(oct10Now);
  const feed = makeDatedFeed(baseFeed, oct10Iso);

  // Even on positive MA 8-1 with active 26-224 opening notice, NO notice alone makes a trip open
  const ma81Summary = api.summarizeForFinder({ unit_id: "ma:8-1" }, feed, { now: oct10Now, targetDate: "2026-10-10" });
  assert.equal(ma81Summary.allowOpen, false, "opening notice alone never sets allowOpen=true");

  const dest81 = { name: "MA 8-1 Launch", kind: "launch", spot: "place:launch:MA 8-1 Launch", unit: "ma:8-1" };
  const dest10 = { name: "MA 10 Launch", kind: "launch", spot: "place:launch:MA 10 Launch", unit: "ma:10" };
  const dest4Unk = { name: "MA 4 Unknown Launch", kind: "launch", spot: "place:launch:MA 4 Unknown Launch", unit: "ma:4" };
  const report = finderRules.screen(
    {}, ["2026-10-10"], "crab", 60, [dest81, dest10, dest4Unk], FINDER_INDEX, feed, oct10Now,
    () => ({ minutes: 20, via: "road" })
  );
  assert.equal(report.open.length, 0, "no notice alone moves a trip into Finder open[]");
  const item81 = report.verify.find(x => x.dest.unit === "ma:8-1");
  const item4 = report.verify.find(x => x.dest.unit === "ma:4");
  assert.ok(item81 && item81.emergency.active.some(n => n.guid === "26-224-137698"));
  assert.ok(item4 && item4.emergency.status === "unverified" && item4.emergency.active.length === 0);

  // Finder & Recon place card agree on MA 8-1, MA 10, MA 4 unknown
  const card81 = recon.render({
    kind: "launch", id: "launch:MA 8-1 Launch", name: "MA 8-1 Launch",
    marineArea: "8-1", answer: "Open for crab", lat: 48.2, lon: -122.5, emergencyFeed: feed
  });
  assert.doesNotMatch(card81, />Open for crab</);
  assert.match(card81, /26-224-137698/);

  const card10 = recon.render({
    kind: "launch", id: "launch:MA 10 Launch", name: "MA 10 Launch",
    marineArea: "10", answer: "Check rules", lat: 47.6, lon: -122.4, emergencyFeed: feed
  });
  assert.doesNotMatch(card10, /26-208-137286|26-224-137698/);

  // Future date with unresolved partial boundary (MA 4 unknown) must NEVER route to Finder scheduled[]
  const futureReport = finderRules.screen(
    {}, ["2026-10-15"], "crab", 60, [dest4Unk],
    { rules: [{ id: "r4", unit: "ma:4", species: "dungeness", start: "2026-10-01", end: "2026-12-31", status: "open", place_type: "any", checked_on: "2026-10-01", source_url: "https://wdfw.wa.gov/fishing/regulations" }] },
    feed, oct10Now, () => ({ minutes: 20, via: "road" })
  );
  assert.equal(futureReport.scheduled.length, 0, "unverified/unresolved boundary must not land in scheduled[]");
  assert.equal(futureReport.verify.length, 1);

  // Finder & Recon place card MUST agree on pier:edmonds emergency notice even when unit="ma:9" is present
  const pierFeed = makeDatedFeed(parseRssViaPython(
    rssItem({
      slug: "26-906-edmonds-pier-closure",
      title: "Edmonds Fishing Pier salmon restriction",
      pubDate: "Fri, 09 Oct 2026 12:30:00 -0700",
      body: `<p><strong>Action:</strong> Restricts salmon retention.</p>
<p><strong>Effective date:</strong> Oct. 1 through Dec. 31, 2026.</p>
<p><strong>Species affected:</strong> Coho salmon.</p>
<p><strong>Location:</strong> Edmonds Fishing Pier.</p>`
    }),
    "2026-10-10T18:00:00Z"
  ), oct10Iso);
  const edmondsPierDest = { name: "Edmonds Pier", kind: "pier", spot: "place:pier:Edmonds Pier", unit: "ma:9", pierUnit: "pier:edmonds" };
  const pierFinderReport = finderRules.screen(
    {}, ["2026-10-10"], "shore", 60, [edmondsPierDest], { rules: [] }, pierFeed, oct10Now,
    () => ({ minutes: 15, via: "road" })
  );
  const pierFinderItem = pierFinderReport.verify.find(x => x.dest.spot === "place:pier:Edmonds Pier");
  assert.ok(pierFinderItem && pierFinderItem.emergency.active.some(n => n.guid === "26-906-edmonds-pier-closure"),
    "Finder must preserve pier:edmonds alongside ma:9 and match pier-scoped emergency notice");
  const pierReconHtml = recon.render({
    kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier",
    marineArea: "9", answer: "Open for coho", lat: 47.81, lon: -122.39, emergencyFeed: pierFeed
  });
  assert.match(pierReconHtml, /26-906-edmonds-pier-closure/, "Recon card must match the same pier:edmonds notice");
  assert.doesNotMatch(pierReconHtml, />Open for coho</);

  // Consumer wiring guards: overlays.js, today.js, my-water.html, trip-pair.js must integrate SalishEmergency
  assert.match(read("site/overlays.js"), /SalishEmergency/, "overlays.js must evaluate marine areas via SalishEmergency");
  assert.match(read("site/today.js"), /SalishEmergency/, "today.js must evaluate rules via SalishEmergency");
  assert.match(read("site/my-water.html"), /emergency\.js/, "my-water.html must load emergency.js");
  assert.match(read("site/trip-pair.js"), /SalishEmergency/, "trip-pair.js must evaluate saved trips via SalishEmergency");
});
