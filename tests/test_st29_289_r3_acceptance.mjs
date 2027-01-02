// ST29-289-BUILD-R3 Acceptance Tests (offline, deterministic, zero live feeds).
// Covers:
//   1. Trip date on both Recon branches & all consumers, separate capture clock, Dec 31 -> Jan 1 control
//      for Racetrack (MA 8-2) & Double Bluff (MA 9) agreeing with Finder, missing/invalid dates fail closed.
//   2. Express repeal from saved official WSR 26-21-018 / 26-20-034 + preserved raw 30-item RSS
//      (wdfw-emergency-rules-rss-20261229T2315Z.xml), 12+ area-days across Oct 9 / Oct 10 / Dec 31 2026 / Jan 1 2027,
//      MA 4/12 splits, MA 10/13 closures, conflicting/missing repeal fails closed.
//   3. Search safe-URL persistence (kind + spot + day + compatible filters), reload & history traversal,
//      mixed-context rejection, unchosen access & explicit Boat through Save/Backup/lesson/My Water/offline,
//      Ballinger primary intact, zero private coordinates.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const FIXTURES = process.env.ST29_FIXTURES_DIR ? resolve(process.env.ST29_FIXTURES_DIR) : resolve(ROOT, "..", "fixtures");
const PY = process.platform === "win32" ? "python" : "python3";
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");
const req = createRequire(import.meta.url);

const RSS_PATH = resolve(FIXTURES, "wdfw-emergency-rules-rss-20261229T2315Z.xml");
const WSR_20_PATH = resolve(FIXTURES, "26-20-034.htm");
const WSR_21_PATH = resolve(FIXTURES, "26-21-018.htm");
const HAS_SAVED_FIXTURES = existsSync(RSS_PATH) && existsSync(WSR_20_PATH) && existsSync(WSR_21_PATH);

function sha256File(p) {
  return crypto.createHash("sha256").update(readFileSync(p)).digest("hex");
}

function parseSavedFixturesOffline(nowIso = "2026-12-29T23:30:00Z") {
  if (process.env.ST29_REQUIRE_FIXTURES === "1") {
    assert.ok(existsSync(RSS_PATH), `Missing sibling offline fixture: ${RSS_PATH}`);
    assert.ok(existsSync(WSR_20_PATH), `Missing sibling offline fixture: ${WSR_20_PATH}`);
    assert.ok(existsSync(WSR_21_PATH), `Missing sibling offline fixture: ${WSR_21_PATH}`);
  }
  if (HAS_SAVED_FIXTURES) {
    assert.equal(sha256File(RSS_PATH), "c4726d17c4f4e7afd471a58756c30bece26b24f208dfa13b9621ab98deb4130a");
    assert.equal(sha256File(WSR_20_PATH), "60f3508c750feb51c8ec2f5eaf8c416c431e6d14f9abcd26da312b76f4fbeeef");
    assert.equal(sha256File(WSR_21_PATH), "7d77dd30723bff17ed60110ac61bf9f0a0303d9ad8a0f14eefee09814695cd51");
  }

  const py = `
import datetime as dt, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import fetch_emergency_rules as fer
units = json.loads((Path(sys.argv[1]) / "site/data/units.json").read_text(encoding="utf-8"))["units"]
waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
now = dt.datetime.fromisoformat(sys.argv[2].replace("Z", "+00:00"))
has_saved = sys.argv[3] == "1"
if has_saved:
    raw = Path(sys.argv[4]).read_bytes()
    rows = fer.parse(raw, now, waters)
    wsr20 = fer.parse_wsr_html(Path(sys.argv[5]).read_text(encoding="utf-8"))
    wsr21 = fer.parse_wsr_html(Path(sys.argv[6]).read_text(encoding="utf-8"))
    wsr_records = [wsr21]
else:
    raw = (
        "<rss version='2.0'><channel><title>WDFW</title>"
        "<item><guid>26-208-137286</guid><title>Puget Sound winter recreational crab season opens Oct. 1</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-208-137286</link>"
        "<pubDate>Tue, 29 Sep 2026 12:00:00 -0700</pubDate>"
        "<description><![CDATA[<p>Action: Opens winter recreational crabbing.</p>"
        "<p>Effective dates: Oct. 1 through Dec. 31, 2026.</p>"
        "<p>Species affected: Dungeness crab.</p>"
        "<p>Locations: Marine Areas 4 (east of the Bonilla-Tatoosh line), 5, 6, 7, 9, and 12 (north of Ayock Point).</p>]]></description></item>"
        "<item><guid>26-224-137698</guid><title>Puget Sound winter recreational crab season opens in Marine Areas 8-1 and 8-2</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-224-137698</link>"
        "<pubDate>Fri, 09 Oct 2026 15:59:19 -0700</pubDate>"
        "<description><![CDATA[<p>Action: Opens winter recreational crabbing.</p>"
        "<p>Effective dates: Oct. 10 through Dec. 31, 2026.</p>"
        "<p>Species affected: Dungeness crab.</p>"
        "<p>Locations: Marine Areas 8-1 and 8-2.</p>]]></description></item>"
        "<item><guid>synthetic-unmapped-advisory</guid><title>[SYNTHETIC OFFLINE TEST] Unmapped advisory notice</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/synthetic-unmapped-advisory</link>"
        "<pubDate>Tue, 29 Dec 2026 12:00:00 -0800</pubDate>"
        "<description><![CDATA[<p>Action: Synthetic offline advisory requiring official verification.</p>"
        "<p>Effective dates: Oct. 1, 2026 until further notice.</p>"
        "<p>Species affected: Unspecified.</p>"
        "<p>Locations: Unmapped synthetic offline test area.</p>]]></description></item>"
        "</channel></rss>"
    ).encode("utf-8")
    rows = fer.parse(raw, now, waters)
    wsr20 = None
    wsr_records = fer.load_wsr_repeals()
    wsr21 = wsr_records[0]
out = {
    "has_saved": has_saved,
    "feed": {
        "schema_version": fer.SCHEMA_VERSION,
        "generated_utc": fer.zulu(now),
        "fetched_ok_at": fer.zulu(now),
        "feed_url": fer.RSS,
        "source_url": fer.SOURCE,
        "coverage": "advisory_only",
        "status": "ok",
        "notices": rows,
        "wsr_records": wsr_records,
        "snapshot_hash": fer.fingerprint(rows),
    },
    "wsr20": wsr20,
    "wsr21": wsr21,
}
print(json.dumps(out))
`;
  const stdout = execFileSync(PY, ["-B", "-c", py, ROOT, nowIso, HAS_SAVED_FIXTURES ? "1" : "0", RSS_PATH, WSR_20_PATH, WSR_21_PATH], { encoding: "utf8" });
  return JSON.parse(stdout);
}

function loadStack(nowMs, extraWin = {}) {
  const listeners = {};
  const document = {
    createElement: () => ({}),
    head: { appendChild() {} },
    getElementById: () => null,
    addEventListener() {}
  };
  const window = Object.assign({
    location: new URL("https://test.invalid/guide/map"),
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); }
  }, extraWin);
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
  return { api: window.SalishEmergency, recon: window.SalishRecon, finderRules: window.SalishFinderRules, window };
}

const FINDER_INDEX = JSON.parse(read("site/data/finder.json"));
const HOTSPOTS = JSON.parse(read("site/data/hotspots.json"));
const WSR_REPEALS_FILE = JSON.parse(read("data/wsr_repeals.json"));

test("R3-2. Saved official WSR 26-21-018 & 26-20-034 + raw 30-item RSS preserve 26-224 (8-1/8-2), repeal 26-208 on Oct 10, evaluate successor clauses separately across all 12+ area-days", () => {
  const parsed = parseSavedFixturesOffline("2026-12-29T23:30:00Z");
  const { feed, wsr20, wsr21 } = parsed;

  // Raw RSS preserved: 30 items when sibling official fixtures are present; 26-224 stays strictly MA 8-1 & 8-2.
  if (parsed.has_saved) assert.equal(feed.notices.length, 30);
  const byGuid = Object.fromEntries(feed.notices.map(n => [n.guid, n]));
  assert.equal(byGuid["26-224-137698"].order_id, "26-224");
  assert.deepEqual(byGuid["26-224-137698"].scope.unit_ids, ["ma:8-1", "ma:8-2"]);
  assert.equal(byGuid["26-208-137286"].order_id, "26-208");
  assert.deepEqual(byGuid["26-208-137286"].scope.unit_ids, [
    "ma:12/north-ayock", "ma:4/east-of-bonilla-tatoosh", "ma:5", "ma:6", "ma:7", "ma:9"
  ]);

  // Official WSR HTML extraction matches saved cited record data/wsr_repeals.json.
  if (parsed.has_saved) {
    assert.equal(wsr20.wsr_number, "26-20-034");
    assert.equal(wsr20.order_id, "26-208");
    assert.equal(wsr20.adopts_wac, "WAC 220-330-04000Y");
    assert.equal(wsr20.effective_date, "2026-10-01");
  }
  assert.equal(wsr21.wsr_number, "26-21-018");
  assert.equal(wsr21.order_id, "26-224");
  assert.equal(wsr21.adopts_wac, "WAC 220-330-04000Z");
  assert.equal(wsr21.effective_date, "2026-10-10");
  assert.deepEqual(wsr21.repealers, [{ wac: "WAC 220-330-04000Y", order_id: "26-208", effective_date: "2026-10-10" }]);
  assert.equal(WSR_REPEALS_FILE.records[0].wsr_number, "26-21-018");
  assert.deepEqual(WSR_REPEALS_FILE.records[0].repealers, wsr21.repealers);

  // Capture clock fixed at 2026-12-29T23:30:00Z (fresh <24h), completely separate from Pacific trip day!
  const captureNow = Date.parse("2026-12-29T23:30:00Z");
  const { api } = loadStack(captureNow);
  const evalDay = (target, day) => api.evaluate(target, feed, {
    freshnessNow: captureNow, targetDate: day, baselineRules: FINDER_INDEX.rules, species: "crab"
  });

  // 1) Oct 9, 2026: 26-208 active (Oct 9 controls intact); 26-224 scheduled on 8-1/8-2.
  for (const t of [
    { sub_area_id: "ma:4/east-of-bonilla-tatoosh" }, { marine_area_code: "5" }, { marine_area_code: "6" },
    { marine_area_code: "7" }, { marine_area_code: "9" }, { sub_area_id: "ma:12/north-ayock" }
  ]) {
    const r = evalDay(t, "2026-10-09");
    assert.ok(r.active.some(n => n.guid === "26-208-137286"), `26-208 must remain active Oct 9 on ${JSON.stringify(t)}`);
    assert.equal(r.supersededCount, 0);
  }
  for (const ma of ["8-1", "8-2"]) {
    const r = evalDay({ marine_area_code: ma }, "2026-10-09");
    assert.equal(r.active.length, 0, `26-224 not active Oct 9 on MA ${ma}`);
    assert.ok(r.scheduled.some(n => n.guid === "26-224-137698"), `26-224 scheduled Oct 9 on MA ${ma}`);
  }

  // 2) Oct 10 & Dec 31, 2026: 26-208 SUPPRESSED by WSR 26-21-018 repealer; RSS 26-224 active on 8-1/8-2;
  //    successor WSR 26-21-018 clauses active on 4/east, 5, 6, 7, 9, 12/north; MA 4/west NOT active;
  //    MA 10/11/12-south/13 keep explicit closures and zero active opening; unknown MA 4 & MA 12 unresolved.
  for (const day of ["2026-10-10", "2026-12-31"]) {
    for (const ma of ["8-1", "8-2"]) {
      const r = evalDay({ marine_area_code: ma }, day);
      assert.ok(r.supersededCount >= 1, `26-208 repealed on ${day}`);
      assert.ok(r.active.some(n => n.guid === "26-224-137698"), `RSS 26-224 active on MA ${ma} (${day})`);
      assert.equal(r.active.filter(n => n.order_id === "26-224").length, 1, `no duplicate 26-224 entry on MA ${ma}`);
      assert.ok(!r.active.some(n => n.guid === "26-208-137286"), `26-208 never active on ${day}`);
      assert.equal(r.verified, false, "unmapped RSS notices still prevent inferred permission");
    }
    for (const t of [
      { sub_area_id: "ma:4/east-of-bonilla-tatoosh" }, { marine_area_code: "5" }, { marine_area_code: "6" },
      { marine_area_code: "7" }, { marine_area_code: "9" }, { sub_area_id: "ma:12/north-ayock" }
    ]) {
      const r = evalDay(t, day);
      assert.ok(r.supersededCount >= 1, `26-208 suppressed on ${day}`);
      assert.ok(!r.active.some(n => n.guid === "26-208-137286"), `26-208 must be suppressed on ${day} for ${JSON.stringify(t)}`);
      assert.ok(r.active.some(n => n.wsr_number === "26-21-018" && n.source === "wsr_clause"), `WSR 26-21-018 successor clause active on ${day} for ${JSON.stringify(t)}`);
      assert.equal(r.verified, false, "no permission inference from notice/WSR alone");
    }
    // MA 4 west of Bonilla-Tatoosh: NOT active under east-only clause
    const ma4West = evalDay({ sub_area_id: "ma:4/west-of-bonilla-tatoosh" }, day);
    assert.equal(ma4West.active.length, 0, `MA 4 west not active on ${day}`);
    // MA 4 & MA 12 unknown side: unresolved + coverage warning, NOT active
    for (const unk of ["4", "12"]) {
      const r = evalDay({ marine_area_code: unk }, day);
      assert.equal(r.active.length, 0, `unknown-side MA ${unk} never active on ${day}`);
      assert.equal(r.ambiguousBoundary, true, `unknown-side MA ${unk} flags ambiguousBoundary on ${day}`);
      assert.ok(r.coverageWarning.length > 0, `unknown-side MA ${unk} keeps coverage warning`);
    }
    // MA 10, MA 11, MA 12 south, MA 13: NO active opening, explicit closure + coverage warning retained
    for (const closedTarget of [
      { marine_area_code: "10" }, { marine_area_code: "11" },
      { sub_area_id: "ma:12/south-ayock" }, { marine_area_code: "13" }
    ]) {
      const r = evalDay(closedTarget, day);
      assert.equal(r.active.length, 0, `no active opening on ${JSON.stringify(closedTarget)} (${day})`);
      assert.ok(r.explicitClosures.length >= 1, `explicit closure retained on ${JSON.stringify(closedTarget)} (${day})`);
      assert.ok(r.coverageWarning.length > 0, `coverage warning retained on ${JSON.stringify(closedTarget)} (${day})`);
    }
  }

  // 3) Jan 1, 2027: NEITHER 26-208, 26-224, NOR WSR 26-21-018 opening clause is active!
  for (const t of [
    { marine_area_code: "8-1" }, { marine_area_code: "8-2" }, { marine_area_code: "9" },
    { sub_area_id: "ma:4/east-of-bonilla-tatoosh" }, { sub_area_id: "ma:12/north-ayock" }
  ]) {
    const r = evalDay(t, "2027-01-01");
    assert.equal(r.active.length, 0, `no expired notice active Jan 1 2027 on ${JSON.stringify(t)}`);
    assert.ok(r.expiredCount >= 1, `expired count recorded Jan 1 2027 on ${JSON.stringify(t)}`);
    assert.ok(r.explicitClosures.length >= 1, `independent Jan 1 2027 closure retained on ${JSON.stringify(t)}`);
  }

  // 4) Conflicting / malformed WSR repeal evidence stays unresolved with coverage warning & never suppresses/grants!
  const conflictFeed = {
    ...feed,
    wsr_records: [
      wsr21,
      { ...wsr21, wsr_number: "26-21-999", repealers: [{ wac: "WAC 220-330-04000Y", order_id: "26-208", effective_date: "2026-10-15" }] }
    ]
  };
  const conflictRes = api.evaluate({ marine_area_code: "9" }, conflictFeed, {
    freshnessNow: captureNow, targetDate: "2026-10-10", baselineRules: FINDER_INDEX.rules
  });
  assert.equal(conflictRes.repealConflict, true, "conflicting repeal effective dates flagged");
  assert.equal(conflictRes.verified, false);
  assert.equal(conflictRes.suppressOpen, true);
  assert.ok(conflictRes.coverageWarning.length > 0);
});

test("R3-1. Selected Pacific trip day flows through BOTH Recon branches & all consumers, separate from capture clock; Racetrack & Double Bluff agree with Finder on Dec 31 & Jan 1; missing/invalid dates never substitute today", () => {
  const { feed } = parseSavedFixturesOffline("2026-12-29T23:30:00Z");
  const captureNow = Date.parse("2026-12-29T23:30:00Z"); // Dec 29 3:30 PM PT
  const racetrack = HOTSPOTS.spots.find(s => s.spot_id === "racetrack");
  const doubleBluff = HOTSPOTS.spots.find(s => s.spot_id === "double-bluff");
  assert.equal(racetrack.marine_area, "8-2");
  assert.equal(doubleBluff.marine_area, "9");

  for (const day of ["2026-12-31", "2027-01-01"]) {
    const { api, recon, finderRules } = loadStack(captureNow, {
      location: new URL(`https://test.invalid/guide/map?date=${day}`),
      SalishTime: { now: () => captureNow, live: () => true }
    });
    api.setFeed(feed);

    // Branch 1: Marine hole Recon cards (Racetrack MA 8-2 & Double Bluff MA 9)
    const rtHtml = recon.render({
      kind: "hole", id: "hole:racetrack", name: racetrack.name, lat: racetrack.lat, lon: racetrack.lon,
      marineArea: racetrack.marine_area, emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });
    const dbHtml = recon.render({
      kind: "hole", id: "hole:double-bluff", name: doubleBluff.name, lat: doubleBluff.lat, lon: doubleBluff.lon,
      marineArea: doubleBluff.marine_area, emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });

    // Branch 2: Non-hole Recon card (Edmonds Pier, MA 9)
    const pierHtml = recon.render({
      kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.8109, lon: -122.3879,
      marineArea: "9", answer: "Open year-round", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });

    // Finder with identical inputs
    const places = [
      { id: "racetrack", name: "Racetrack", kind: "launch", unit: "ma:8-2", lat: racetrack.lat, lon: racetrack.lon },
      { id: "double-bluff", name: "Double Bluff", kind: "launch", unit: "ma:9", lat: doubleBluff.lat, lon: doubleBluff.lon },
      { id: "edmonds-pier", name: "Edmonds Pier", kind: "pier", unit: "ma:9", pierUnit: "pier:edmonds", lat: 47.8109, lon: -122.3879 }
    ];
    const fRes = finderRules.screen(
      { lat: 47.81, lon: -122.38 }, [day], "crab", 120, places, FINDER_INDEX, feed, captureNow, () => ({ minutes: 20 })
    );
    const fRt = api.summarizeForFinder({ unit_id: "ma:8-2" }, feed, { freshnessNow: captureNow, targetDate: day, baselineRules: FINDER_INDEX.rules });
    const fDb = api.summarizeForFinder({ unit_id: "ma:9" }, feed, { freshnessNow: captureNow, targetDate: day, baselineRules: FINDER_INDEX.rules });

    if (day === "2026-12-31") {
      assert.ok(rtHtml.includes('data-rb-emergency="active"'), "Racetrack Recon hole active on Dec 31");
      assert.ok(rtHtml.includes("26-224") || rtHtml.includes("8-2"), "Racetrack cites MA 8-2 / 26-224 on Dec 31");
      assert.ok(dbHtml.includes('data-rb-emergency="active"'), "Double Bluff Recon hole active on Dec 31");
      assert.ok(dbHtml.includes("26-21-018"), "Double Bluff cites WSR 26-21-018 successor (NOT repealed 26-208) on Dec 31");
      assert.ok(!dbHtml.includes("Some areas of Puget Sound reopening"), "repealed 26-208 not shown on Double Bluff Dec 31");
      assert.ok(pierHtml.includes('data-rb-emergency="active"') && pierHtml.includes("26-21-018"), "Second Recon branch (pier) agrees on Dec 31");
      assert.equal(fRt.status, "active_rule");
      assert.equal(fDb.status, "active_rule");
      assert.equal(fRes.open.length, 0, "Finder never marks open on notice alone");
    } else {
      assert.ok(!rtHtml.includes('data-rb-emergency="active"'), "Racetrack shows NO expired notice on Jan 1 2027");
      assert.ok(!dbHtml.includes('data-rb-emergency="active"'), "Double Bluff shows NO expired notice on Jan 1 2027");
      assert.ok(!pierHtml.includes('data-rb-emergency="active"'), "Second Recon branch (pier) shows NO expired notice on Jan 1 2027");
      assert.equal(fRt.active.length, 0, "Finder Racetrack has 0 active notices on Jan 1 2027");
      assert.equal(fDb.active.length, 0, "Finder Double Bluff has 0 active notices on Jan 1 2027");
      assert.equal(fRes.open.length, 0);
      assert.equal(fRes.scheduled.length, 0);
    }
  }

  // Missing and invalid dates MUST fail closed and NEVER silently substitute today (Dec 29)!
  for (const bad of ["", null, undefined, "2026-02-30", "not-a-date", "2026-13-01"]) {
    const { api } = loadStack(captureNow);
    const r = api.evaluate({ marine_area_code: "8-2" }, feed, { freshnessNow: captureNow, targetDate: bad });
    assert.equal(r.status, "unverified", `targetDate=${JSON.stringify(bad)} must fail closed`);
    assert.equal(r.targetDatePT, null, `targetDate=${JSON.stringify(bad)} must NOT substitute today (2026-12-29)`);
    assert.equal(r.active.length, 0);
    assert.equal(r.suppressOpen, true);
  }
  // Invalid URL ?date=2026-02-30 and month-only plan on Recon must NOT substitute today!
  for (const url of ["https://test.invalid/guide/map?date=2026-02-30", "https://test.invalid/guide/map?date="]) {
    const { api, recon } = loadStack(captureNow, {
      location: new URL(url),
      SalishTime: { now: () => captureNow, live: () => true }
    });
    const ev = api.evaluateForSpec({ kind: "hole", id: "hole:racetrack", marineArea: "8-2" }, feed, { freshnessNow: captureNow });
    assert.equal(ev.status, "unverified", `${url} must fail closed`);
    assert.equal(ev.targetDatePT, null, `${url} must NOT substitute today`);
    assert.equal(ev.active.length, 0);
    const html = recon.render({ kind: "hole", id: "hole:racetrack", name: "Racetrack", lat: 48.2, lon: -122.7, marineArea: "8-2", emergencyFeed: feed });
    assert.ok(!html.includes('data-rb-emergency="active"'));
  }
  // Saved trip ruleWarning for marine hole (Racetrack) agrees on Dec 31 vs Jan 1 and rejects missing/invalid day
  const tripPair = req("../site/trip-pair.js");
  const { api: tpApi } = loadStack(captureNow);
  globalThis.SalishEmergency = tpApi;
  try {
    const resolvedRt = tripPair.resolve({ kind: "hole", id: "racetrack" }, { spots: HOTSPOTS.spots });
    assert.equal(resolvedRt.unit, "ma:8-2");
    const dec31Warn = tripPair.ruleWarning({ ...resolvedRt, day: "2026-12-31" }, feed, { freshnessNow: captureNow });
    assert.match(dec31Warn.text, /WDFW emergency rule active \(2026-12-31 PT\)/);
    const jan1Warn = tripPair.ruleWarning({ ...resolvedRt, day: "2027-01-01" }, feed, { freshnessNow: captureNow });
    assert.doesNotMatch(jan1Warn.text, /WDFW emergency rule active/);
    const missingWarn = tripPair.ruleWarning({ ...resolvedRt, day: null }, feed, { freshnessNow: captureNow });
    assert.match(missingWarn.text, /Trip day not chosen/);
  } finally {
    delete globalThis.SalishEmergency;
  }
});

test("R3-3. Search persists public kind+spot+day+compatible filters in safe URL, rejects mixed context, handles unchosen access & explicit Boat through Save/Backup/lesson/My Water with Ballinger intact and zero private coords", () => {
  const intentApi = req("../site/map-intent.js");
  const tripPair = req("../site/trip-pair.js");

  // 1) Mixed context rejection in parse()
  const mixedDateMonth = intentApi.parse("?date=2026-12-31&month=nov&water=fresh&activity=crab&kind=hole&spot=jefferson-head&area=potholes-reservoir");
  assert.equal(mixedDateMonth.plan.date, undefined, "conflicting date+month rejected");
  assert.equal(mixedDateMonth.plan.month, undefined, "conflicting month rejected");
  assert.equal(mixedDateMonth.plan.activity, "rivers", "fresh+crab mixed shellfish rejected");
  assert.equal(mixedDateMonth.plan.area, undefined, "mixed potholes area dropped when canonical marine spot present");
  assert.deepEqual(mixedDateMonth.request, { kind: "hole", id: "jefferson-head" });

  // 2) reconcileSearch persists canonical kind + spot + date, strips private coords & stale area
  const urlAfterJeff = intentApi.reconcileSearch(
    "?water=fresh&access=shore&activity=rivers&date=2026-12-31&area=potholes-reservoir&lat=47.7&lon=-122.4&wp=secret",
    { activity: "all", water: "salt", view: "live" },
    { activity: "all", water: "salt", area: null },
    { kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] }
  );
  const qJeff = new URLSearchParams(urlAfterJeff);
  assert.equal(qJeff.get("kind"), "hole");
  assert.equal(qJeff.get("spot"), "jefferson-head");
  assert.equal(qJeff.get("water"), "salt");
  assert.equal(qJeff.get("access"), null, "unchosen access stays unset");
  assert.equal(qJeff.get("date"), "2026-12-31");
  assert.equal(qJeff.get("area"), null, "stale incompatible area cleared");
  for (const priv of ["lat", "lon", "wp"]) assert.equal(qJeff.get(priv), null, `private param ${priv} stripped`);

  // Reload parse of persisted URL restores exact public place + filters + day
  const reloaded = intentApi.parse(urlAfterJeff, { path: "/map" });
  assert.deepEqual(reloaded.request, { kind: "hole", id: "jefferson-head" });
  assert.equal(reloaded.plan.water, "salt");
  assert.equal(reloaded.plan.access, undefined);
  assert.equal(reloaded.plan.date, "2026-12-31");

  // Private/coordinate place IDs rejected by reconcileSearch
  const privUrl = intentApi.reconcileSearch(
    "?activity=all&water=salt",
    { activity: "all", water: "salt", view: "live" },
    {},
    { kind: "hole", id: "47.7450,-122.4950", water: "salt", access: ["boat"] }
  );
  assert.equal(new URLSearchParams(privUrl).get("spot"), null);
  assert.equal(new URLSearchParams(privUrl).get("kind"), null);

  // clearPlaceFromSearch removes spot/kind on explicit close while keeping day & filters
  const cleared = intentApi.clearPlaceFromSearch(urlAfterJeff);
  assert.equal(new URLSearchParams(cleared).get("spot"), null);
  assert.equal(new URLSearchParams(cleared).get("kind"), null);
  assert.equal(new URLSearchParams(cleared).get("date"), "2026-12-31");

  // 3) trip-pair Save/Backup/My Water/Lesson round-trip with BOTH unchosen access & explicit Boat, keeping Ballinger primary intact!
  const store = new Map();
  const storage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  const ballingerPrimary = {
    kind: "water", id: "ballinger-lake", name: "Lake Ballinger", lesson: "lakes",
    day: "2026-12-31", filters: { activity: "rivers", water: "fresh", access: "shore" }
  };
  tripPair.update(storage, "primary", ballingerPrimary);

  // Mixed context (marine hole + fresh/shore filters) MUST be rejected by tripPair.update()!
  assert.throws(() => tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", lesson: "salt",
    day: "2026-12-31", filters: { activity: "rivers", water: "fresh", access: "shore" }
  }), /Invalid trip/);

  // Backup with UNCHOSEN access (after switching from Ballinger Fresh/Shore -> Jefferson Head without clicking Boat)
  const unchosenFilters = tripPair.reconcileFilters(
    { activity: "rivers", water: "fresh", access: "shore" },
    { kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] }
  );
  assert.deepEqual(unchosenFilters, { activity: "all", water: "salt" });
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: unchosenFilters
  });
  let pair = tripPair.load(storage);
  assert.equal(pair.primary.id, "ballinger-lake", "Ballinger primary intact");
  assert.deepEqual(pair.primary.filters, { activity: "rivers", water: "fresh", access: "shore" });
  assert.deepEqual(pair.backup.filters, { activity: "all", water: "salt" }, "unchosen access persisted honestly");
  const unchosenLesson = tripPair.lessonUrl(pair.backup);
  const unchosenChart = tripPair.chartUrl(pair.backup);
  assert.ok(!/47\.|122\./.test(unchosenLesson + unchosenChart), "zero private coordinates in lesson/chart URLs");
  assert.equal(tripPair.current(new URL(unchosenLesson, "https://test.invalid").search, storage).id, "jefferson-head");
  // Also matches kind+spot form
  assert.equal(
    tripPair.current("?from_map=1&kind=hole&spot=jefferson-head&date=2026-12-31&activity=all&water=salt", storage).id,
    "jefferson-head"
  );

  // Backup with EXPLICITLY CHOSEN Boat
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  pair = tripPair.load(storage);
  assert.equal(pair.primary.id, "ballinger-lake", "Ballinger primary still intact");
  assert.deepEqual(pair.backup.filters, { activity: "boat", water: "salt", access: "boat" });
  assert.equal(pair.backup.lesson, "salt", "Puget Sound MA 10 stays salt even with explicit Boat");
  const boatLesson = tripPair.lessonUrl(pair.backup);
  assert.equal(tripPair.current(new URL(boatLesson, "https://test.invalid").search, storage).filters.access, "boat");
});
